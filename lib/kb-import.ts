// Knowledge-base import from a camp's public FAQ web page (issue #13).
//
// A director pastes one URL. The server fetches the page (public internet
// only, with size and time limits), pulls out question-and-answer pairs and
// shows them as proposed entries. Nothing is saved until the director reviews
// them. This module has no Next or Supabase imports so it can be unit-tested.

import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { KnowledgeCategory } from "@/lib/supabase/database.types";

export interface ImportedEntry {
  title: string;
  content: string;
  category: KnowledgeCategory;
}

export const IMPORT_LIMITS = {
  /** Largest page we'll read, in bytes. A long FAQ page is 100-300 KB. */
  maxBytes: 1_500_000,
  /** Whole fetch, including redirects. */
  timeoutMs: 8_000,
  maxRedirects: 3,
  maxEntries: 60,
  maxTitleChars: 160,
  maxContentChars: 1_500,
} as const;

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet"];

/**
 * Checks a pasted URL before anything is fetched: http(s) only, no user
 * name or password, the usual ports, and not a private or local host.
 * A bare domain ("campbigcanoe.ca/faq") is read as https.
 */
export function checkImportUrl(raw: string): UrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Paste the address of your FAQ page." };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: "That doesn't look like a web address." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "Only http and https web pages can be imported." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Web addresses with a user name or password can't be imported." };
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    return { ok: false, error: "Only pages on the standard web ports can be imported." };
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    host === "localhost" ||
    (!host.includes(".") && !isIP(host)) ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return { ok: false, error: "Only public web pages can be imported." };
  }
  if (isIP(host) && isPrivateAddress(host)) {
    return { ok: false, error: "Only public web pages can be imported." };
  }
  return { ok: true, url };
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const PRIVATE_V4: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3], // multicast and reserved, through 255.255.255.255
];

/** True for loopback, private, link-local, carrier-grade NAT and reserved addresses. */
export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const n = ipv4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (lower === "::" || lower === "::1") return true;
    const first = parseInt(lower.split(":")[0] || "0", 16);
    // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast.
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
  }
  return true; // not an IP at all: refuse rather than guess
}

export type LookupFn = (host: string) => Promise<string[]>;

const defaultLookup: LookupFn = async (host) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

export class ImportError extends Error {}

/**
 * Fetches a public web page as text. Every hop (including redirects) is
 * checked again, and every address the host resolves to must be public.
 */
export async function fetchFaqPage(
  rawUrl: string,
  options: { fetchImpl?: typeof fetch; lookup?: LookupFn } = {}
): Promise<{ html: string; finalUrl: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const lookup = options.lookup ?? defaultLookup;
  const signal = AbortSignal.timeout(IMPORT_LIMITS.timeoutMs);

  let current = rawUrl;
  for (let hop = 0; hop <= IMPORT_LIMITS.maxRedirects; hop++) {
    const check = checkImportUrl(current);
    if (!check.ok) throw new ImportError(check.error);
    const host = check.url.hostname.replace(/^\[|\]$/g, "");
    if (!isIP(host)) {
      let addresses: string[];
      try {
        addresses = await lookup(host);
      } catch {
        throw new ImportError("We couldn't find that website. Check the address and try again.");
      }
      if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
        throw new ImportError("Only public web pages can be imported.");
      }
    }

    let response: Response;
    try {
      response = await fetchImpl(check.url.toString(), {
        redirect: "manual",
        signal,
        headers: { accept: "text/html,application/xhtml+xml" },
      });
    } catch (error) {
      if ((error as Error)?.name === "TimeoutError" || (error as Error)?.name === "AbortError") {
        throw new ImportError("That page took too long to load. Try again, or add entries by hand.");
      }
      throw new ImportError("We couldn't load that page. Check the address and try again.");
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new ImportError("That page redirects somewhere we can't follow.");
      current = new URL(location, check.url).toString();
      continue;
    }
    if (!response.ok) {
      throw new ImportError(`That page didn't load (the website answered ${response.status}).`);
    }
    const type = response.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml\+xml/i.test(type)) {
      throw new ImportError("That address isn't a web page. PDF handbooks are coming separately.");
    }
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > IMPORT_LIMITS.maxBytes) throw new ImportError("That page is too large to import.");
    const html = await readLimited(response, IMPORT_LIMITS.maxBytes);
    return { html, finalUrl: check.url.toString() };
  }
  throw new ImportError("That page redirects too many times.");
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ImportError("That page is too large to import.");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'",
  rdquo: '"', ldquo: '"', ndash: "–", mdash: "—", hellip: "…", eacute: "é", egrave: "è",
  agrave: "à", ccedil: "ç", copy: "©", reg: "®", trade: "™", bull: "•", middot: "·",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

const CATEGORY_RULES: Array<[KnowledgeCategory, RegExp]> = [
  ["pickup_times", /\b(pick ?-?up|drop ?-?off|sign[- ]?(in|out)|check[- ]?(in|out)|arriv\w*|depart\w*|bus(es)?|transportation|shuttle|what time)\b/i],
  ["rules", /\b(phones?|devices?|technology|electronics?|smartwatch\w*|rules?|behaviou?r|visit\w*|mail|letters?|care packages?|candy|cabin requests?|bunk\w*|homesick\w*)\b/i],
  ["packing_list", /\b(pack(ing)?|bring|luggage|clothing|clothes|what to wear|sleeping bag|label)\b/i],
  ["policy", /\b(refunds?|cancel\w*|payments?|fees?|cost|price|discounts?|deposits?|balance|medic\w*|nurse|doctor|allerg\w*|epipen|diet\w*|insurance|subsid\w*|bursar\w*|scholarships?|financial|policy|policies|tax receipts?)\b/i],
];

/** A best guess; the director can change it before saving. */
export function guessCategory(title: string, content = ""): KnowledgeCategory {
  for (const [category, re] of CATEGORY_RULES) if (re.test(title)) return category;
  for (const [category, re] of CATEGORY_RULES) if (re.test(content)) return category;
  return "other";
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (sentenceEnd > max * 0.5 ? cut.slice(0, sentenceEnd + 1) : cut.replace(/\s+\S*$/, "")) + " …";
}

/** schema.org FAQPage markup, which many CMS FAQ plugins add. */
function extractJsonLd(html: string): Array<{ title: string; content: string }> {
  const pairs: Array<{ title: string; content: string }> = [];
  const blocks = html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const type = obj["@type"];
    const isQuestion = type === "Question" || (Array.isArray(type) && type.includes("Question"));
    if (isQuestion && typeof obj.name === "string") {
      const answer = obj.acceptedAnswer as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
      const first = Array.isArray(answer) ? answer[0] : answer;
      const text = typeof first?.text === "string" ? first.text : "";
      if (text) pairs.push({ title: stripTags(obj.name), content: stripTags(text) });
      return;
    }
    for (const value of Object.values(obj)) if (value && typeof value === "object") visit(value);
  };
  for (const [, json] of blocks) {
    try {
      visit(JSON.parse(json));
    } catch {
      // Malformed JSON-LD is common; fall back to the page text.
    }
  }
  return pairs;
}

const HEADING = "\u0001H";
const QUESTION = "\u0001Q";
const BOLD_END = "\u0003";

/** Opening words of a question written without a heading or label. */
const QUESTION_START =
  /^(how|what|when|where|why|who|which|whom|whose|do|does|did|is|are|was|were|can|could|will|would|should|may|might|if|any|has|have|am)\b/i;

/** The page's readable text as lines, with headings and question labels marked. */
function pageLines(html: string): string[] {
  let body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|nav|header|footer|form|aside|select|button(?![^>]*aria-expanded))\b[\s\S]*?<\/\1>/gi, " ");
  const main = body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (main) body = main[1];
  body = body
    .replace(/<h([1-6])\b[^>]*>/gi, `\n${HEADING}$1 `)
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<(dt|summary|button)\b[^>]*>/gi, `\n${QUESTION} `)
    .replace(/<\/(dt|summary|button)>/gi, "\n")
    .replace(/<\/(strong|b)>/gi, BOLD_END)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|li|ul|ol|dd|dl|section|article|details|tr|td|th|table|tbody|thead|main|blockquote|figure|figcaption|hr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  return decodeEntities(body)
    .split("\n")
    .flatMap((line) => {
      // "<p><strong>What time is pickup?</strong> Pickup is at 4.</p>"
      const inline = line.match(/^([^\u0001\u0003]{3,200}\?)\s*\u0003\s*(\S[\s\S]*)$/);
      if (inline) return [`${QUESTION} ${inline[1]}`, inline[2]];
      return [line];
    })
    .map((line) => line.replace(/\u0003/g, " ").replace(/[ \t ]+/g, " ").trim())
    .filter((line) => line.replace(/^\u0001[HQ]\d?\s*/, "").length > 0);
}

/**
 * Pulls question-and-answer pairs from a FAQ page. Uses schema.org FAQPage
 * markup when present; otherwise questions are headings, <dt>/<summary>
 * labels, bold lead-ins or short lines ending in "?", and the answer is the
 * text up to the next question or heading. When a page has fewer than three
 * questions, its headed sections are offered instead (an info page laid out
 * as "Pickup" / "What to bring" rather than as questions).
 */
export function extractFaqEntries(html: string): ImportedEntry[] {
  let pairs = extractJsonLd(html);

  if (pairs.length < 3) {
    const questions: Array<{ title: string; content: string[] }> = [];
    const sections: Array<{ title: string; level: number; content: string[] }> = [];
    let open: { content: string[] } | null = null;

    for (const raw of pageLines(html)) {
      const heading = raw.match(/^\u0001H([1-6])\s*(.*)$/);
      const label = raw.match(/^\u0001Q\s*(.*)$/);
      const text = (heading?.[2] ?? label?.[1] ?? raw).trim();
      const looksLikeQuestion = text.endsWith("?") && text.length <= 200 && QUESTION_START.test(text);

      if ((heading && text.endsWith("?")) || label || (!heading && looksLikeQuestion)) {
        const q = { title: text, content: [] as string[] };
        questions.push(q);
        open = q;
      } else if (heading) {
        const s = { title: text, level: Number(heading[1]), content: [] as string[] };
        sections.push(s);
        open = Number(heading[1]) >= 2 ? s : null;
      } else if (open) {
        open.content.push(text);
      }
    }

    const asPairs = (items: Array<{ title: string; content: string[] }>) =>
      items
        .map((item) => ({ title: item.title, content: item.content.join("\n").trim() }))
        .filter((p) => p.content.length > 0);

    const fromQuestions = asPairs(questions);
    pairs = fromQuestions.length >= Math.max(3, pairs.length)
      ? fromQuestions
      : pairs.length > 0
        ? pairs
        : [...fromQuestions, ...asPairs(sections.filter((s) => s.level >= 2 && s.level <= 4)).filter((p) => p.content.length >= 40)];
  }

  const seen = new Set<string>();
  const entries: ImportedEntry[] = [];
  for (const pair of pairs) {
    const title = clip(pair.title.replace(/^(q|question)\s*[:.)-]\s*/i, ""), IMPORT_LIMITS.maxTitleChars);
    const content = clip(pair.content.replace(/^(a|answer)\s*[:.)-]\s*/i, ""), IMPORT_LIMITS.maxContentChars);
    const key = title.toLowerCase();
    if (!title || !content || seen.has(key)) continue;
    seen.add(key);
    entries.push({ title, content, category: guessCategory(title, content) });
    if (entries.length >= IMPORT_LIMITS.maxEntries) break;
  }
  return entries;
}
