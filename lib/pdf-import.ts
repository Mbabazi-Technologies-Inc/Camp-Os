// Bringing in answers from a parent handbook PDF (issue #14). The file is read
// in memory and never stored. Headings are found by their size compared with
// the ordinary text; everything under a heading becomes its answer.

import { ImportError, extractFaqEntriesFromText, guessCategory, IMPORT_LIMITS, type ImportedEntry } from "@/lib/kb-import";

export const PDF_LIMITS = { maxBytes: 4_000_000, maxPages: 80, timeoutMs: 20_000 } as const;

export interface PdfLine {
  text: string;
  /** Height of the letters, in points. */
  size: number;
  page: number;
}

const PACKING = /\b(pack(ing)?|what to bring|bring to camp|clothing list|gear list)\b/i;
const tidy = (text: string) => text.replace(/[ \t\u00a0]+/g, " ").trim();

/** The size most of the words are set in. */
function bodySize(lines: PdfLine[]): number {
  const letters = new Map<number, number>();
  for (const { text, size } of lines) letters.set(size, (letters.get(size) ?? 0) + text.length);
  return [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** Page numbers and lines repeated on many pages (the handbook's name, the year). */
function dropFurniture(lines: PdfLine[]): PdfLine[] {
  const pages = new Set(lines.map((l) => l.page)).size;
  const key = (text: string) => text.toLowerCase().replace(/\d+/g, "#");
  const seenOn = new Map<string, Set<number>>();
  for (const line of lines) seenOn.set(key(line.text), (seenOn.get(key(line.text)) ?? new Set()).add(line.page));
  return lines.filter(
    (line) =>
      !/^(page\s*)?\d{1,3}(\s*(of|\/)\s*\d{1,3})?$/i.test(line.text) &&
      !(pages >= 3 && line.text.length < 80 && seenOn.get(key(line.text))!.size > pages / 2)
  );
}

/**
 * Turns a handbook's lines into proposed answers. A packing list stays one
 * answer, with its smaller headings kept inside it.
 */
export function entriesFromPdfLines(raw: PdfLine[]): ImportedEntry[] {
  const lines = dropFurniture(raw.map((l) => ({ ...l, text: tidy(l.text) })).filter((l) => l.text));
  const body = bodySize(lines);
  const isHeading = (l: PdfLine) => l.size >= body * 1.12 && l.text.length <= 120 && /[a-z]/i.test(l.text);

  type Section = { title: string; size: number; content: string[] };
  const sections: Section[] = [];
  let current: Section | null = null;
  let joining = false;
  for (const line of lines) {
    if (!isHeading(line)) {
      current?.content.push(line.text);
      joining = false;
    } else if (current && joining && current.size === line.size && current.content.length === 0) {
      current.title += ` ${line.text}`; // a heading that runs over two lines
    } else if (current && PACKING.test(current.title) && line.size < current.size) {
      current.content.push(`${line.text}:`);
      joining = false;
    } else {
      current = { title: line.text, size: line.size, content: [] };
      sections.push(current);
      joining = true;
    }
  }

  const seen = new Set<string>();
  const entries: ImportedEntry[] = [];
  for (const section of sections) {
    const title = tidy(section.title).slice(0, IMPORT_LIMITS.maxTitleChars);
    const content = flow(section.content);
    if (content.length < 15 || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    // Answers are never cut silently: a long section is split into parts.
    const parts = split(content, 5_000);
    parts.forEach((part, i) =>
      entries.push({
        title: parts.length > 1 ? `${title} (part ${i + 1})` : title,
        content: part,
        category: PACKING.test(title) ? "packing_list" : guessCategory(title, content),
      })
    );
  }
  if (entries.length >= 2) return entries.slice(0, IMPORT_LIMITS.maxTotalEntries);
  // All one size: look for questions, the way pasted text is read.
  const asText = extractFaqEntriesFromText(lines.map((l) => l.text).join("\n"));
  return asText.length > entries.length ? asText : entries;
}

/** Rejoins lines the page's width broke, and keeps list items on their own lines. */
function flow(lines: string[]): string {
  let out = "";
  for (const raw of lines) {
    const bullet = /^[\u2022\u25cf\u25aa\u25e6\u2023\uf0b7*\-\u2013]\s*(?=\S)/.test(raw);
    const line = raw.replace(/^[\u2022\u25cf\u25aa\u25e6\u2023\uf0b7*\-\u2013]\s*(?=\S)/, "- ");
    if (!out) out = line;
    else if (bullet || /:$/.test(line) || /(^|\n)[^\n]*:$/.test(out)) out += `\n${line}`;
    else out += ` ${line}`;
  }
  return out.trim();
}

function split(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const cut = rest.slice(0, max);
    const at = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". ") + 1);
    const end = at > max / 2 ? at : max;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  parts.push(rest);
  return parts;
}

/** Reads the words of a PDF, top to bottom, with their sizes. */
export async function readPdfLines(data: Uint8Array): Promise<PdfLine[]> {
  if (data.byteLength > PDF_LIMITS.maxBytes) {
    throw new ImportError("That file is over 4 MB. Save a smaller copy, or paste the text instead.");
  }
  if (!Buffer.from(data.subarray(0, 1024)).toString("latin1").includes("%PDF-")) {
    throw new ImportError("That file isn't a PDF.");
  }
  const { getDocumentProxy } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(data);
  } catch (error) {
    throw new ImportError(
      (error as Error)?.name === "PasswordException"
        ? "That PDF has a password. Save a copy without one and try again."
        : "We couldn't open that PDF. Try saving it again, or paste the text instead."
    );
  }
  try {
    if (pdf.numPages > PDF_LIMITS.maxPages) {
      throw new ImportError(`That PDF has more than ${PDF_LIMITS.maxPages} pages. Try one section at a time.`);
    }
    const deadline = Date.now() + PDF_LIMITS.timeoutMs;
    const lines: PdfLine[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      if (Date.now() > deadline) throw new ImportError("That PDF took too long to read. Try one section at a time.");
      const { items } = await (await pdf.getPage(n)).getTextContent();
      let line: { text: string; size: number; y: number; end: number } | null = null;
      const finish = () => {
        if (line && line.text.trim()) lines.push({ text: line.text, size: Math.round(line.size * 2) / 2, page: n });
        line = null;
      };
      for (const item of items) {
        if (!("str" in item)) continue;
        const [, , c, d, x, y] = item.transform as number[];
        const size = Math.hypot(c, d);
        // A new height on the page, or a jump back to the left, is a new line.
        if (line && (Math.abs(line.y - y) > size * 0.5 || x < line.end - size * 4)) finish();
        if (item.str) {
          if (!line) line = { text: "", size: 0, y, end: x };
          if (line.text && x - line.end > size * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(item.str)) line.text += " ";
          line.text += item.str;
          if (item.str.trim()) line.size = Math.max(line.size, size);
          line.end = x + item.width;
        }
        if (item.hasEOL) finish();
      }
      finish();
    }
    if (lines.reduce((sum, l) => sum + l.text.length, 0) < 40) {
      throw new ImportError("That PDF is a scan, so there are no words to read. Paste the text instead.");
    }
    return lines;
  } finally {
    await pdf.cleanup().catch(() => undefined);
  }
}
