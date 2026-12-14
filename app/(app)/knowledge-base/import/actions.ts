"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWritableCamp } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { field } from "@/lib/form";
import { withSaved } from "@/lib/saved";
import { DEMO_FAQ_HTML } from "@/lib/demo/sample-faq";
import {
  IMPORT_LIMITS,
  ImportError,
  checkImportUrl,
  extractFaqEntries,
  fetchFaqPage,
  type ImportedEntry,
} from "@/lib/kb-import";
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
  const raw = field(formData, "url");
  const check = checkImportUrl(raw);
  if (!check.ok) return { error: check.error, sourceUrl: raw, at: Date.now() };

  let html: string;
  let sourceUrl = check.url.toString();
  try {
    if (isSupabaseConfigured()) {
      const page = await fetchFaqPage(sourceUrl);
      html = page.html;
      sourceUrl = page.finalUrl;
    } else {
      html = DEMO_FAQ_HTML;
    }
  } catch (error) {
    return {
      sourceUrl: raw,
      error: error instanceof ImportError ? error.message : "We couldn't load that page. Try again.",
      at: Date.now(),
    };
  }

  const entries = extractFaqEntries(html);
  if (entries.length === 0) {
    return {
      sourceUrl,
      error:
        "We couldn't find questions and answers on that page. Try the page that lists your FAQ, or add entries by hand.",
      at: Date.now(),
    };
  }
  const at = Date.now();
  return { sourceUrl, entries, elapsedMs: at - started, at };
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

  const count = Math.min(Number(field(formData, "count")) || 0, IMPORT_LIMITS.maxEntries);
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
    `${rows.length} ${rows.length === 1 ? "entry" : "entries"} imported` +
    (skipped > 0 ? ` (${skipped} already in your knowledge base)` : "");
  redirect(withSaved("/knowledge-base", message));
}
