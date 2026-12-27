"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWritableCamp } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { field } from "@/lib/form";
import { withSaved } from "@/lib/saved";
import { DEMO_FAQ_HTML, DEMO_VERIFICATION_HTML } from "@/lib/demo/sample-faq";
import {
  IMPORT_LIMITS,
  ImportBlockedError,
  ImportError,
  MAX_PASTED_CHARS,
  checkImportUrl,
  extractFaqEntries,
  readPastedText,
  fetchFaqPage,
  importFromUrls,
  reviewedCount,
  isVerificationPage,
  splitUrls,
  type ImportedEntry,
  type PageFailure,
} from "@/lib/kb-import";
import { PDF_LIMITS, entriesFromPdfLines, readPdfLines } from "@/lib/pdf-import";
import { KNOWLEDGE_CATEGORY_LABELS } from "@/lib/labels";
import type { KnowledgeCategory } from "@/lib/supabase/database.types";

export interface ReviewEntry extends ImportedEntry {
  /** False when the director unticked it; absent means ticked. */
  include?: boolean;
}

export interface ImportPreviewState {
  sourceUrl?: string;
  entries?: ReviewEntry[];
  /** How long finding the entries took, for the setup-time measure. */
  elapsedMs?: number;
  error?: string;
  /** What went wrong with a handbook PDF. */
  pdfError?: string;
  /** The website showed a security check, so the paste box is opened. */
  blocked?: boolean;
  /** Text the director pasted, kept so a failed attempt can be edited. */
  pastedText?: string;
  /** Several addresses: the ones that couldn't be read, with the reason. */
  failures?: PageFailure[];
  /** Pasted text: lines skipped as website menus, shown so nothing vanishes unseen. */
  skippedMenuLines?: string[];
  /** Pasted text: the director asked to keep menu lines. */
  keepMenuLines?: boolean;
  /** When this state was made, so the form shows the newest of preview/save. */
  at?: number;
}

async function requireDirector() {
  const ctx = await requireWritableCamp();
  if (ctx.role !== "director") redirect("/knowledge-base");
  return ctx;
}

/**
 * Fetches the pasted page and returns proposed entries. Nothing is saved
 * here. In demo mode the bundled sample FAQ stands in for the internet.
 * The page's text is never logged.
 */
export async function previewFaqImport(
  _prev: ImportPreviewState,
  formData: FormData
): Promise<ImportPreviewState> {
  await requireDirector();
  const started = Date.now();

  // "Paste your FAQ text": for sites whose security check blocks a server
  // visit, or camps whose answers aren't on one page. Never logged.
  if (field(formData, "mode") === "paste") {
    const text = field(formData, "text");
    if (!text.trim()) {
      return { error: "Paste the FAQ text from your website first.", blocked: true, at: Date.now() };
    }
    if (text.length > MAX_PASTED_CHARS) {
      return {
        error: "That's more text than we can read at once. Paste one page at a time.",
        blocked: true,
        pastedText: text.slice(0, MAX_PASTED_CHARS),
        at: Date.now(),
      };
    }
    const keepMenuLines = field(formData, "keep_menu") === "on";
    const { entries, skippedMenuLines } = readPastedText(text, { keepMenuLines });
    if (entries.length === 0) {
      return {
        error:
          "We couldn't find questions and answers in that text. Make sure each question is on its own line, followed by its answer.",
        blocked: true,
        pastedText: text,
        skippedMenuLines,
        keepMenuLines,
        at: Date.now(),
      };
    }
    const at = Date.now();
    return { sourceUrl: "", entries, elapsedMs: at - started, pastedText: text, skippedMenuLines, keepMenuLines, at };
  }

  // A parent handbook. Read in memory; the file itself is never kept.
  if (field(formData, "mode") === "pdf") {
    const file = formData.get("handbook");
    if (!(file instanceof File) || file.size === 0) return { pdfError: "Choose your handbook first.", at: Date.now() };
    if (file.size > PDF_LIMITS.maxBytes) {
      return { pdfError: "That file is over 4 MB. Save a smaller copy, or paste the text instead.", at: Date.now() };
    }
    try {
      const entries = entriesFromPdfLines(await readPdfLines(new Uint8Array(await file.arrayBuffer())));
      if (entries.length === 0) {
        return { pdfError: "We couldn't find headings or questions in that PDF. Paste the text instead.", at: Date.now() };
      }
      const at = Date.now();
      return { sourceUrl: "", entries, elapsedMs: at - started, at };
    } catch (error) {
      return {
        pdfError: error instanceof ImportError ? error.message : "We couldn't read that PDF. Paste the text instead.",
        at: Date.now(),
      };
    }
  }

  const raw = field(formData, "url");
  const urls = splitUrls(raw);
  if (urls.length > 1) return previewSeveral(raw, urls, started);

  // One address (possibly pasted twice): check the split address, not the
  // raw box, so a repeated line can't be glued into one URL.
  const check = checkImportUrl(urls[0] ?? raw);
  if (!check.ok) return { error: check.error, sourceUrl: raw, at: Date.now() };

  let html: string;
  let sourceUrl = check.url.toString();
  try {
    if (isSupabaseConfigured()) {
      const page = await fetchFaqPage(sourceUrl);
      html = page.html;
      sourceUrl = page.finalUrl;
    } else {
      html = demoPage(check.url);
      if (isVerificationPage(html)) throw new ImportBlockedError();
    }
  } catch (error) {
    return {
      sourceUrl: raw,
      error: error instanceof ImportError ? error.message : "We couldn't load that page. Try again.",
      blocked: error instanceof ImportBlockedError,
      at: Date.now(),
    };
  }

  const entries = extractFaqEntries(html);
  if (entries.length === 0) {
    return {
      sourceUrl,
      error:
        "We couldn't find questions and answers on that page. Try the page that lists your FAQ, paste the text instead, or add answers by hand.",
      blocked: true,
      at: Date.now(),
    };
  }
  const at = Date.now();
  return { sourceUrl, entries, elapsedMs: at - started, at };
}

/**
 * Demo mode: a sample page stands in for the internet. An address with
 * "blocked" in it shows what a site's security check looks like.
 */
function demoPage(url: URL): string {
  return /blocked/i.test(url.pathname + url.hostname) ? DEMO_VERIFICATION_HTML : DEMO_FAQ_HTML;
}

/**
 * Several addresses (issue #36): every address is checked before anything is
 * fetched, then the pages are read a few at a time within one time limit.
 * Pages that fail are listed and the rest still import.
 */
async function previewSeveral(raw: string, urls: string[], started: number): Promise<ImportPreviewState> {
  if (urls.length > IMPORT_LIMITS.maxUrls) {
    return { error: `You can import up to ${IMPORT_LIMITS.maxUrls} addresses at a time.`, sourceUrl: raw, at: Date.now() };
  }
  const checked: string[] = [];
  for (const url of urls) {
    const check = checkImportUrl(url);
    if (!check.ok) return { error: `${url}: ${check.error}`, sourceUrl: raw, at: Date.now() };
    // Normalised (scheme and host lower-cased); path and query keep their case.
    const normalised = check.url.toString();
    if (!checked.includes(normalised)) checked.push(normalised);
  }

  const readPage = async (url: string, timeoutMs: number) => {
    if (isSupabaseConfigured()) return (await fetchFaqPage(url, { timeoutMs })).html;
    const check = checkImportUrl(url);
    const html = check.ok ? demoPage(check.url) : DEMO_FAQ_HTML;
    if (isVerificationPage(html)) throw new ImportBlockedError();
    return html;
  };
  const { entries, failures } = await importFromUrls(checked, readPage);
  const blocked = failures.some((f) => f.blocked);

  if (entries.length === 0) {
    return {
      sourceUrl: raw,
      error: blocked
        ? "We couldn't read any of those pages. If your website has a security check, copy the FAQ text from your browser and paste it below instead."
        : "We couldn't find questions and answers on any of those pages. Paste the text below, or add answers by hand.",
      failures,
      blocked: true,
      at: Date.now(),
    };
  }
  const at = Date.now();
  return { sourceUrl: raw, entries, failures, elapsedMs: at - started, at };
}

const CATEGORIES = new Set(Object.keys(KNOWLEDGE_CATEGORY_LABELS));

/**
 * Saves the entries the director kept, skipping titles the camp already has.
 * If the database refuses, the reviewed form comes back with the director's
 * edits and an error, so nothing they changed is lost.
 */
export async function saveImportedEntries(
  _prev: ImportPreviewState,
  formData: FormData
): Promise<ImportPreviewState> {
  const { supabase, campId } = await requireDirector();

  const count = reviewedCount(field(formData, "count"));
  const reviewed: ReviewEntry[] = [];
  for (let i = 0; i < count; i++) {
    const rawCategory = field(formData, `category-${i}`);
    reviewed.push({
      include: field(formData, `include-${i}`) === "on",
      title: field(formData, `title-${i}`).trim().slice(0, 200),
      content: field(formData, `content-${i}`).trim().slice(0, 5000),
      category: (CATEGORIES.has(rawCategory) ? rawCategory : "other") as KnowledgeCategory,
    });
  }
  const sourceUrl = field(formData, "source_url");
  const picked = reviewed.filter((entry) => entry.include && entry.title && entry.content);
  const keepReview = (error: string): ImportPreviewState => ({
    sourceUrl,
    entries: reviewed,
    error,
    at: Date.now(),
  });

  const { data: existing, error: readError } = await supabase
    .from("knowledge_base")
    .select("title")
    .eq("camp_id", campId);
  if (readError) return keepReview("We couldn't save just now. Your changes are still here; try again.");

  const existingTitles = new Set((existing ?? []).map((e) => e.title.toLowerCase()));
  const rows = picked
    .filter((entry) => {
      const key = entry.title.toLowerCase();
      if (existingTitles.has(key)) return false;
      existingTitles.add(key);
      return true;
    })
    .map(({ title, content, category }) => ({ camp_id: campId, title, content, category }));

  if (rows.length > 0) {
    const { error } = await supabase.from("knowledge_base").insert(rows);
    if (error) return keepReview("We couldn't save just now. Your changes are still here; try again.");
  }

  revalidatePath("/knowledge-base");
  revalidatePath("/dashboard");
  const skipped = picked.length - rows.length;
  const message =
    `${rows.length} ${rows.length === 1 ? "answer" : "answers"} added` +
    (skipped > 0 ? ` (${skipped} you already had)` : "");
  redirect(withSaved("/knowledge-base", message));
}
