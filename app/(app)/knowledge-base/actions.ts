"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWritableCamp } from "@/lib/auth";
import { KB_STARTERS, RENTAL_STARTERS, type KnowledgeStarter } from "@/lib/kb-starters";
import type { KnowledgeCategory } from "@/lib/supabase/database.types";
import { field } from "@/lib/form";
import { withSaved } from "@/lib/saved";

export async function createKnowledgeEntry(formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const title = field(formData, "title").trim();
  const content = field(formData, "content").trim();
  if (!title || !content) return;

  const category = ((field(formData, "category") || "other") as KnowledgeCategory) || "other";

  await supabase.from("knowledge_base").insert({
    camp_id: campId,
    title,
    content,
    category,
  });

  revalidatePath("/knowledge-base");
}

export async function updateKnowledgeEntry(id: string, formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const title = field(formData, "title").trim();
  const content = field(formData, "content").trim();
  if (!title || !content) return;
  const category = ((field(formData, "category") || "other") as KnowledgeCategory) || "other";

  await supabase
    .from("knowledge_base")
    .update({ title, content, category })
    .eq("id", id)
    .eq("camp_id", campId);

  revalidatePath("/knowledge-base");
  redirect(withSaved("/knowledge-base", "Entry saved"));
}

export async function deleteKnowledgeEntry(id: string) {
  const { supabase, campId } = await requireWritableCamp();

  await supabase.from("knowledge_base").delete().eq("id", id).eq("camp_id", campId);

  revalidatePath("/knowledge-base");
  redirect(withSaved("/knowledge-base", "Entry deleted"));
}

// Adds the starter pack of common camp policies for the director to edit.
// Skips any starter whose title already exists so it can't create duplicates.
export async function addStarterPack() {
  await addStarters(KB_STARTERS);
}

/** The same, for camps that also rent their site to groups. */
export async function addRentalStarters() {
  await addStarters(RENTAL_STARTERS);
  redirect(withSaved("/knowledge-base", "Rental answers added. Fill in the blanks"));
}

async function addStarters(starters: KnowledgeStarter[]) {
  const { supabase, campId } = await requireWritableCamp();

  const { data: existing } = await supabase
    .from("knowledge_base")
    .select("title")
    .eq("camp_id", campId);

  const existingTitles = new Set((existing ?? []).map((e) => e.title.toLowerCase()));

  const rows = starters.filter(
    (starter) => !existingTitles.has(starter.title.toLowerCase())
  ).map((starter) => ({
    camp_id: campId,
    title: starter.title,
    content: starter.content,
    category: starter.category,
  }));

  if (rows.length > 0) {
    await supabase.from("knowledge_base").insert(rows);
  }

  revalidatePath("/knowledge-base");
  revalidatePath("/dashboard");
}
