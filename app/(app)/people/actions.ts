"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWritableCamp } from "@/lib/auth";
import { field } from "@/lib/form";
import { withSaved } from "@/lib/saved";

function revalidatePeople() {
  revalidatePath("/people/campers");
  revalidatePath("/people/guardians");
  revalidatePath("/people/staff");
}

// --- Guardians -------------------------------------------------------------

export async function createGuardian(formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const firstName = field(formData, "first_name").trim();
  const lastName = field(formData, "last_name").trim();
  if (!firstName || !lastName) return;

  await supabase.from("guardians").insert({
    camp_id: campId,
    first_name: firstName,
    last_name: lastName,
    email: field(formData, "email").trim() || null,
    phone: field(formData, "phone").trim() || null,
    relationship: field(formData, "relationship").trim() || null,
    notes: field(formData, "notes").trim() || null,
  });

  revalidatePeople();
}

export async function updateGuardian(id: string, formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const firstName = field(formData, "first_name").trim();
  const lastName = field(formData, "last_name").trim();
  if (!firstName || !lastName) return;

  await supabase
    .from("guardians")
    .update({
      first_name: firstName,
      last_name: lastName,
      email: field(formData, "email").trim() || null,
      phone: field(formData, "phone").trim() || null,
      relationship: field(formData, "relationship").trim() || null,
      notes: field(formData, "notes").trim() || null,
    })
    .eq("id", id)
    .eq("camp_id", campId);

  revalidatePeople();
  redirect(withSaved("/people/guardians", "Guardian saved"));
}

export async function deleteGuardian(id: string) {
  const { supabase, campId } = await requireWritableCamp();
  await supabase.from("guardians").delete().eq("id", id).eq("camp_id", campId);
  revalidatePeople();
  redirect(withSaved("/people/guardians", "Guardian deleted"));
}

// --- Campers -----------------------------------------------------------------

export async function createCamper(formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const firstName = field(formData, "first_name").trim();
  const lastName = field(formData, "last_name").trim();
  if (!firstName || !lastName) return;

  const ageRaw = field(formData, "age").trim();
  const age = ageRaw ? Number(ageRaw) : null;
  const guardianId = field(formData, "guardian_id").trim() || null;

  await supabase.from("campers").insert({
    camp_id: campId,
    first_name: firstName,
    last_name: lastName,
    cabin: field(formData, "cabin").trim() || null,
    age: age !== null && Number.isFinite(age) ? age : null,
    guardian_id: guardianId,
    notes: field(formData, "notes").trim() || null,
  });

  revalidatePeople();
}

export async function updateCamper(id: string, formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const firstName = field(formData, "first_name").trim();
  const lastName = field(formData, "last_name").trim();
  if (!firstName || !lastName) return;

  const ageRaw = field(formData, "age").trim();
  const age = ageRaw ? Number(ageRaw) : null;
  const guardianId = field(formData, "guardian_id").trim() || null;

  await supabase
    .from("campers")
    .update({
      first_name: firstName,
      last_name: lastName,
      cabin: field(formData, "cabin").trim() || null,
      age: age !== null && Number.isFinite(age) ? age : null,
      guardian_id: guardianId,
      notes: field(formData, "notes").trim() || null,
    })
    .eq("id", id)
    .eq("camp_id", campId);

  revalidatePeople();
  redirect(withSaved("/people/campers", "Camper saved"));
}

export async function deleteCamper(id: string) {
  const { supabase, campId } = await requireWritableCamp();
  await supabase.from("campers").delete().eq("id", id).eq("camp_id", campId);
  revalidatePeople();
  redirect(withSaved("/people/campers", "Camper deleted"));
}

// --- Staff -------------------------------------------------------------------

// Only directors change staff records: they decide who has access, until when,
// and who is under 18. The database enforces the same.
async function requireDirector() {
  const ctx = await requireWritableCamp();
  if (ctx.role !== "director") redirect(withSaved("/people/staff", "Only directors can change staff records"));
  return ctx;
}

// Shared by add and edit. Summer staff get an access end date, after which
// routines stop reaching them.
function staffFields(formData: FormData) {
  const season = field(formData, "season") === "summer" ? "summer" : "year_round";
  return {
    role: field(formData, "role").trim() || null,
    team: field(formData, "team").trim() || null,
    email: field(formData, "email").trim() || null,
    phone: field(formData, "phone").trim() || null,
    notes: field(formData, "notes").trim() || null,
    season: season as "summer" | "year_round",
    access_ends: season === "summer" ? field(formData, "access_ends").trim() || null : null,
    under_18: field(formData, "under_18") === "on",
  };
}

export async function createStaff(formData: FormData) {
  const { supabase, campId } = await requireDirector();

  const firstName = field(formData, "first_name").trim();
  const lastName = field(formData, "last_name").trim();
  if (!firstName || !lastName) return;

  await supabase.from("staff").insert({
    camp_id: campId,
    first_name: firstName,
    last_name: lastName,
    ...staffFields(formData),
  });

  revalidatePeople();
}

export async function updateStaff(id: string, formData: FormData) {
  const { supabase, campId } = await requireDirector();

  const firstName = field(formData, "first_name").trim();
  const lastName = field(formData, "last_name").trim();
  if (!firstName || !lastName) return;

  await supabase
    .from("staff")
    .update({
      first_name: firstName,
      last_name: lastName,
      ...staffFields(formData),
    })
    .eq("id", id)
    .eq("camp_id", campId);

  revalidatePeople();
  revalidatePath("/tasks", "layout");
  redirect(withSaved(`/people/staff/${id}`, "Staff member saved"));
}

export async function deleteStaff(id: string) {
  const { supabase, campId } = await requireDirector();
  await supabase.from("staff").delete().eq("id", id).eq("camp_id", campId);
  revalidatePeople();
  redirect(withSaved("/people/staff", "Staff member deleted"));
}
