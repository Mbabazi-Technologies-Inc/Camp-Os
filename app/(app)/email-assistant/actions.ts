"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWritableCamp } from "@/lib/auth";
import { analyzeAndDraftEmail, type EmailAnalysis } from "@/lib/ai/email";
import { getGmailConnection } from "@/lib/gmail-account";
import { listInboxMessages, getMessage, createReplyDraft } from "@/lib/gmail";
import type { createClient } from "@/lib/supabase/server";
import type { EmailCategory, EmailUrgency } from "@/lib/supabase/database.types";
import { field } from "@/lib/form";
import { withSaved } from "@/lib/saved";
import { cleanEnquiry } from "@/lib/enquiry";
import { syncRetreatGroupToCalendar } from "@/lib/retreat-calendar";

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function fetchKnowledgeBase(supabase: Supabase, campId: string) {
  const { data } = await supabase
    .from("knowledge_base")
    .select("id, category, title, content")
    .eq("camp_id", campId)
    .order("updated_at", { ascending: false });
  return data ?? [];
}

async function fetchRegistrationPortalUrl(supabase: Supabase, campId: string) {
  const { data } = await supabase
    .from("camps")
    .select("registration_portal_url")
    .eq("id", campId)
    .maybeSingle();
  return data?.registration_portal_url ?? null;
}

function revalidateEmailViews(id?: string) {
  revalidatePath("/email-assistant");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/email-assistant/${id}`);
}

function analysisFields(analysis: EmailAnalysis) {
  return {
    category: analysis.category,
    urgency: analysis.urgency,
    ai_summary: analysis.summary,
    ai_draft: analysis.draft,
    edited_draft: analysis.draft,
    suggested_task_title: analysis.suggested_task?.title ?? null,
    suggested_task_due: analysis.suggested_task?.due_date ?? null,
    ai_sources: analysis.sources,
    group_enquiry: analysis.group_enquiry,
  };
}

export async function createEmailDraft(formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const originalEmail = field(formData, "original_email").trim();
  if (!originalEmail) {
    redirect("/email-assistant/new?error=" + encodeURIComponent("Paste the email text first."));
  }

  const senderName = field(formData, "sender_name").trim() || null;
  const senderEmail = field(formData, "sender_email").trim() || null;
  const subject = field(formData, "subject").trim() || null;

  const knowledgeBase = await fetchKnowledgeBase(supabase, campId);
  const registrationPortalUrl = await fetchRegistrationPortalUrl(supabase, campId);

  let analysis: EmailAnalysis;
  try {
    analysis = await analyzeAndDraftEmail({
      originalEmail,
      senderName,
      subject,
      knowledgeBase,
      registrationPortalUrl,
    });
  } catch {
    redirect(
      "/email-assistant/new?error=" +
        encodeURIComponent("We couldn't write a reply for that email. Please try again.")
    );
  }

  const { data: draft, error } = await supabase
    .from("email_drafts")
    .insert({
      camp_id: campId,
      original_email: originalEmail,
      sender_name: senderName,
      sender_email: senderEmail,
      subject,
      source: "manual",
      status: "pending",
      ...analysisFields(analysis),
    })
    .select("id")
    .single();

  if (error || !draft) {
    redirect(
      "/email-assistant/new?error=" + encodeURIComponent("Could not save the draft. Please try again.")
    );
  }

  revalidateEmailViews();
  redirect(`/email-assistant/${draft.id}`);
}

/** The email to check after this one: the next in the list, or back round to the first. */
async function nextToCheck(supabase: Supabase, campId: string, id: string, createdAt: string) {
  const { data } = await supabase
    .from("email_drafts")
    .select("id, created_at")
    .eq("camp_id", campId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });
  const others = (data ?? []).filter((d) => d.id !== id);
  return (others.find((d) => d.created_at < createdAt) ?? others[0])?.id ?? null;
}

/**
 * Saves what the director decided about one email, then moves them to the next.
 * Approving can also add the follow-up task and the group's booking, so one tap
 * finishes the email. Nothing here sends anything.
 */
export async function saveEmailDraft(id: string, formData: FormData) {
  const { supabase, campId, userId } = await requireWritableCamp();

  const editedDraft = field(formData, "edited_draft");
  const category = (field(formData, "category") || "other") as EmailCategory;
  const urgency = (field(formData, "urgency") || "medium") as EmailUrgency;
  const intent = field(formData, "intent") || "save";
  const status = intent === "approve" ? "approved" : intent === "dismiss" ? "dismissed" : "pending";

  const { data: draft } = await supabase
    .from("email_drafts")
    .select("*")
    .eq("id", id)
    .eq("camp_id", campId)
    .maybeSingle();
  if (!draft) redirect("/email-assistant");

  await supabase
    .from("email_drafts")
    .update({ edited_draft: editedDraft, category, urgency, status })
    .eq("id", id)
    .eq("camp_id", campId);

  const done: string[] = [];
  let needsCopying = false;

  if (status === "approved") {
    if (draft.source === "gmail" && draft.gmail_thread_id && draft.sender_email) {
      // The reply also goes into the Gmail DRAFTS folder (never the outbox).
      try {
        const connection = await getGmailConnection(supabase, campId);
        if (!connection) throw new Error("Gmail is not connected");
        await createReplyDraft(connection.accessToken, {
          threadId: draft.gmail_thread_id,
          to: draft.sender_email,
          subject: draft.subject ?? "",
          body: editedDraft,
        });
        done.push("Reply saved in your Gmail drafts.");
      } catch {
        // The approval stands; say plainly that Gmail didn't get it.
        done.push("Approved, but it didn't reach Gmail. Copy it from here.");
        needsCopying = true;
      }
    } else if (field(formData, "copied") === "yes") {
      done.push("Copied. Paste it into your email.");
    } else {
      done.push("Approved. Copy the reply from here.");
      needsCopying = true;
    }

    if (field(formData, "add_task") === "on" && (await addSuggestedTask(supabase, campId, userId, id))) {
      done.push("Task added.");
    }
    if (field(formData, "add_booking") === "on" && !draft.retreat_group_id) {
      const booking = cleanEnquiry({
        group_name: field(formData, "booking_name"),
        arrival_date: field(formData, "booking_arrival"),
        departure_date: field(formData, "booking_departure"),
        headcount: field(formData, "booking_headcount"),
      });
      const { data: group } = await supabase
        .from("retreat_groups")
        .insert({
          camp_id: campId,
          name: booking?.group_name ?? draft.sender_name ?? "New group",
          contact_name: draft.sender_name,
          contact_email: draft.sender_email,
          arrival_date: booking?.arrival_date ?? null,
          departure_date: booking?.departure_date ?? null,
          headcount: booking?.headcount ?? null,
          status: "inquiry",
        })
        .select("id")
        .maybeSingle();
      if (group) {
        await supabase
          .from("email_drafts")
          .update({ retreat_group_id: group.id })
          .eq("id", id)
          .eq("camp_id", campId);
        await syncRetreatGroupToCalendar(supabase, campId, group.id);
        revalidatePath("/", "layout");
        done.push("Booking added to Groups.");
      } else {
        done.push("The booking couldn't be saved. Add it in Groups.");
      }
    }
  }

  revalidateEmailViews(id);

  if (intent === "save") redirect(withSaved(`/email-assistant/${id}`, "Saved"));
  if (status === "dismissed") done.push("Moved to Done without a reply.");
  // Stay here when the reply still has to be copied, so it can't be lost.
  if (needsCopying) redirect(withSaved(`/email-assistant/${id}`, done.join(" ")));

  const next = await nextToCheck(supabase, campId, id, draft.created_at);
  if (!next && intent === "skip") done.push("That's the only one waiting.");
  const target = next ? `/email-assistant/${next}` : "/email-assistant";
  redirect(done.length ? withSaved(target, done.join(" ")) : target);
}

export async function regenerateDraft(id: string, formData: FormData) {
  const { supabase, campId } = await requireWritableCamp();

  const { data: draft } = await supabase
    .from("email_drafts")
    .select("original_email, sender_name, subject")
    .eq("id", id)
    .eq("camp_id", campId)
    .maybeSingle();

  if (!draft) redirect("/email-assistant");

  const instructions = field(formData, "instructions").trim();
  const knowledgeBase = await fetchKnowledgeBase(supabase, campId);
  const registrationPortalUrl = await fetchRegistrationPortalUrl(supabase, campId);

  let analysis: EmailAnalysis;
  try {
    analysis = await analyzeAndDraftEmail({
      originalEmail: draft.original_email,
      senderName: draft.sender_name,
      subject: draft.subject,
      knowledgeBase,
      registrationPortalUrl,
      instructions: instructions || undefined,
    });
  } catch {
    redirect(
      `/email-assistant/${id}?error=` +
        encodeURIComponent(
          "We couldn't rewrite the reply. Yours is unchanged, so please try again."
        )
    );
  }

  await supabase
    .from("email_drafts")
    .update({ status: "pending", ...analysisFields(analysis) })
    .eq("id", id)
    .eq("camp_id", campId);

  revalidateEmailViews(id);
  redirect(`/email-assistant/${id}`);
}

export async function deleteEmailDraft(id: string) {
  const { supabase, campId } = await requireWritableCamp();

  await supabase.from("email_drafts").delete().eq("id", id).eq("camp_id", campId);

  revalidateEmailViews();
  redirect("/email-assistant");
}

/** Adds the follow-up the email needs, once. Returns whether a task was added. */
async function addSuggestedTask(supabase: Supabase, campId: string, userId: string, id: string) {
  const { data: draft } = await supabase
    .from("email_drafts")
    .select("suggested_task_title, suggested_task_due, suggested_task_accepted")
    .eq("id", id)
    .eq("camp_id", campId)
    .maybeSingle();

  if (!draft?.suggested_task_title || draft.suggested_task_accepted) return false;

  const { error } = await supabase.from("tasks").insert({
    camp_id: campId,
    created_by: userId,
    title: draft.suggested_task_title,
    due_date: draft.suggested_task_due,
    priority: "medium",
    source_email_id: id,
  });
  if (error) return false;

  await supabase
    .from("email_drafts")
    .update({ suggested_task_accepted: true })
    .eq("id", id)
    .eq("camp_id", campId);
  revalidatePath("/tasks");
  return true;
}

// Pulls recent Gmail inbox messages into the assistant, skipping anything
// already imported, and runs AI triage on each new one.
export async function syncGmailInbox() {
  const { supabase, campId } = await requireWritableCamp();

  const connection = await getGmailConnection(supabase, campId);
  if (!connection) {
    redirect(
      "/email-assistant?error=" +
        encodeURIComponent("Connect Gmail in Settings before syncing.")
    );
  }

  let imported = 0;
  let skipped = 0;

  try {
    const messages = await listInboxMessages(connection.accessToken, 10);

    const ids = messages.map((m) => m.id);
    const { data: existing } = ids.length
      ? await supabase
          .from("email_drafts")
          .select("gmail_message_id")
          .eq("camp_id", campId)
          .in("gmail_message_id", ids)
      : { data: [] };
    const known = new Set((existing ?? []).map((e) => e.gmail_message_id));

    const knowledgeBase = await fetchKnowledgeBase(supabase, campId);
    const registrationPortalUrl = await fetchRegistrationPortalUrl(supabase, campId);

    for (const summary of messages) {
      if (known.has(summary.id)) {
        skipped++;
        continue;
      }

      const message = await getMessage(connection.accessToken, summary.id);

      // Skip messages the camp sent to itself / empty bodies.
      if (!message.bodyText.trim() || message.fromEmail === connection.email) {
        skipped++;
        continue;
      }

      let analysis: EmailAnalysis;
      try {
        analysis = await analyzeAndDraftEmail({
          originalEmail: message.bodyText,
          senderName: message.fromName,
          subject: message.subject,
          knowledgeBase,
          registrationPortalUrl,
        });
      } catch {
        continue; // Leave it for the next sync rather than failing the batch.
      }

      await supabase.from("email_drafts").insert({
        camp_id: campId,
        original_email: message.bodyText,
        sender_name: message.fromName,
        sender_email: message.fromEmail,
        subject: message.subject,
        source: "gmail",
        gmail_message_id: message.id,
        gmail_thread_id: message.threadId,
        status: "pending",
        ...analysisFields(analysis),
      });
      imported++;
    }

    await supabase
      .from("gmail_accounts")
      .update({ last_synced_at: new Date().toISOString() })
      .eq("camp_id", campId);
  } catch {
    redirect(
      "/email-assistant?error=" +
        encodeURIComponent("Gmail sync failed partway through. Please try again.")
    );
  }

  revalidateEmailViews();
  redirect(
    "/email-assistant?notice=" +
      encodeURIComponent(
        imported > 0
          ? `Imported ${imported} new email${imported === 1 ? "" : "s"} from Gmail.`
          : skipped > 0
            ? "You're up to date - no new emails to import."
            : "No recent emails found in the inbox."
      )
  );
}
