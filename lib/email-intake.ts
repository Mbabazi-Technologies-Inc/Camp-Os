import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { createServerStore } from "@/lib/supabase/admin";
import { isOpenAIConfigured, isSupabaseConfigured } from "@/lib/env";
import { analyzeAndDraftEmail, type EmailAnalysis } from "@/lib/ai/email";
import { aiLimits } from "@/lib/ai/model";
import { analyzeOffline } from "@/lib/ai/offline";
import { scanEmail } from "@/lib/ai/sensitive";
import type { DraftProblem } from "@/lib/supabase/database.types";

// The one path every email takes, whether it was pasted, pulled from Gmail or
// forwarded: load the camp's answers, check for private details, check the AI
// allowance, write the reply.

type Supabase = Pick<Awaited<ReturnType<typeof createClient>>, "from">;

export interface IncomingEmail {
  originalEmail: string;
  senderName: string | null;
  subject: string | null;
  instructions?: string;
}

export function analysisFields(analysis: EmailAnalysis) {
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
    sensitive_kinds: analysis.sensitive ?? null,
    draft_problem: null as DraftProblem | null,
  };
}

/**
 * What to store when no reply was written: the email is still sorted, by the
 * rules on our own server, and says why the reply is blank.
 */
export function unwrittenFields(email: IncomingEmail, problem: DraftProblem) {
  const sorted = analyzeOffline({ ...email, knowledgeBase: [] });
  return {
    ...analysisFields(sorted),
    ai_draft: null,
    edited_draft: null,
    ai_sources: null,
    draft_problem: problem,
  };
}

/** True while the camp still has AI replies left today and this month. */
async function claimAiDraft(campId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  const { daily, monthly } = aiLimits();
  const { data, error } = await createServerStore().rpc("claim_ai_draft", {
    p_camp: campId,
    p_daily: daily,
    p_monthly: monthly,
  });
  // If the count can't be checked, don't spend: the email is kept either way.
  if (error) throw new Error("Couldn't check the AI allowance");
  return data === true;
}

/** Everything about an email that depends on writing its reply, ready to save. Never throws. */
export async function prepareReply(supabase: Supabase, campId: string, email: IncomingEmail) {
  try {
    const [{ data: answers }, { data: camp }] = await Promise.all([
      supabase
        .from("knowledge_base")
        .select("id, category, title, content")
        .eq("camp_id", campId)
        .order("updated_at", { ascending: false }),
      supabase
        .from("camps")
        .select("registration_portal_url, health_contact, dietary_contact, billing_contact")
        .eq("id", campId)
        .maybeSingle(),
    ]);
    // Private emails never reach the AI, so they don't use up the allowance.
    const usesAi =
      isOpenAIConfigured() &&
      !scanEmail({ subject: email.subject, body: email.originalEmail, instructions: email.instructions }).sensitive;
    if (usesAi && !(await claimAiDraft(campId))) return unwrittenFields(email, "limit");

    return analysisFields(
      await analyzeAndDraftEmail({
        ...email,
        knowledgeBase: answers ?? [],
        registrationPortalUrl: camp?.registration_portal_url ?? null,
        contacts: camp ?? undefined,
      })
    );
  } catch (error) {
    // The kind of failure only: never the email or the reply.
    console.error("Writing a reply failed:", error instanceof Error ? error.name : "unknown");
    return unwrittenFields(email, "failed");
  }
}
