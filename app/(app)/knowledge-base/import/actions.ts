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

export interface ImportPreviewState {
  sourceUrl?: string;
  entries?: ImportedEntry[];
  /** How long finding the entries took, for the setup-time measure. */
  elapsedMs?: number;
  error?: string;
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
  if (!check.ok) return { error: check.error, sourceUrl: raw };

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
    };
  }

  const entries = extractFaqEntries(html);
  if (entries.length === 0) {
    return {
      sourceUrl,
      error:
        "We couldn't find questions and answers on that page. Try the page that lists your FAQ, or add entries by hand.",
    };
  }
  return { sourceUrl, entries, elapsedMs: Date.now() - started };
}

const CATEGORIES = new Set(Object.keys(KNOWLEDGE_CATEGORY_LABELS));

/** Saves the entries the director kept, skipping titles the camp already has. */
export async function saveImportedEntries(formData: FormData) {
  const { supabase, campId } = await requireDirector();

  const count = Math.min(Number(field(formData, "count")) || 0, IMPORT_LIMITS.maxEntries);
  const picked: Array<{ title: string; content: string; category: KnowledgeCategory }> = [];
  for (let i = 0; i < count; i++) {
    if (field(formData, `include-${i}`) !== "on") continue;
    const title = field(formData, `title-${i}`).trim().slice(0, 200);
    const content = field(formData, `content-${i}`).trim().slice(0, 5000);
    const rawCategory = field(formData, `category-${i}`);
    const category = (CATEGORIES.has(rawCategory) ? rawCategory : "other") as KnowledgeCategory;
    if (title && content) picked.push({ title, content, category });
  }

  const { data: existing } = await supabase.from("knowledge_base").select("title").eq("camp_id", campId);
  const existingTitles = new Set((existing ?? []).map((e) => e.title.toLowerCase()));
  const rows = picked
    .filter((entry) => {
      const key = entry.title.toLowerCase();
      if (existingTitles.has(key)) return false;
      existingTitles.add(key);
      return true;
    })
    .map((entry) => ({ camp_id: campId, ...entry }));

  if (rows.length > 0) await supabase.from("knowledge_base").insert(rows);

  revalidatePath("/knowledge-base");
  revalidatePath("/dashboard");
  const skipped = picked.length - rows.length;
  const message =
    `${rows.length} ${rows.length === 1 ? "entry" : "entries"} imported` +
    (skipped > 0 ? ` (${skipped} already in your knowledge base)` : "");
  redirect(withSaved("/knowledge-base", message));
}
