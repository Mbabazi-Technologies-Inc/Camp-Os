import { todayISODate } from "@/lib/dates";
import { getOpenAIClient } from "@/lib/openai";
import { isOpenAIConfigured } from "@/lib/env";
import { cleanEnquiry, type GroupEnquiry } from "@/lib/enquiry";
import { resolveSources, selectKnowledge, type KnowledgeSource } from "./kb-select";
import { analyzeOffline, gradeUrgency } from "./offline";
import {
  holdingDraft,
  categoryForSensitive,
  scanEmail,
  sensitiveSummary,
  type SensitiveKind,
} from "./sensitive";
import { aiModel, reasoningFor } from "./model";
import { contactLines, type CampContacts } from "@/lib/contacts";
import { portalPromptLine } from "@/lib/registration-portal";
import type { EmailCategory, EmailUrgency } from "@/lib/supabase/database.types";

export interface KnowledgeSnippet {
  /** The entry's id, when it came from the database; used to link "Based on". */
  id?: string | null;
  category: string;
  title: string;
  content: string;
}

export interface SuggestedTask {
  title: string;
  due_date: string | null;
}

export interface EmailAnalysis {
  category: EmailCategory;
  urgency: EmailUrgency;
  summary: string;
  draft: string;
  suggested_task: SuggestedTask | null;
  /**
   * The knowledge-base entries the draft's facts came from (#37). Only entries
   * the writer was actually given can appear. Empty when none matched,
   * null when the reply was not written from camp answers at all.
   */
  sources: KnowledgeSource[] | null;
  /** Set when a group is asking to stay, so a booking can be made with the reply. */
  group_enquiry: GroupEnquiry | null;
  /** Set when the sensitive-content guard kept this email away from the model. */
  sensitive?: SensitiveKind[];
}

export type { KnowledgeSource };

const EMAIL_CATEGORIES: EmailCategory[] = [
  "pickup",
  "medical",
  "behavior",
  "billing",
  "logistics",
  "general",
  "other",
];

const EMAIL_URGENCIES: EmailUrgency[] = ["low", "medium", "high", "urgent"];

const SYSTEM_PROMPT = `You are an administrative assistant to a summer camp director. \
You triage incoming parent/guardian emails and draft calm, warm, professional replies. \
Ground every factual claim (dates, times, prices, rules) only in the camp knowledge base \
provided to you. If the knowledge base doesn't cover something the email asks about, say \
so plainly in the draft and note that the director will confirm - never invent camp-specific \
facts. You never send anything yourself; you only prepare a draft for a human to review, \
edit, and send. Keep the tone reassuring and concise, suitable for a busy parent.

Knowledge base entries can be out of date. Compare every date, deadline and season in them with \
TODAY'S DATE. If a deadline or date has passed, or an entry is about an earlier year or season, \
don't offer it as current: don't promise that discount, price, date or place, and say the office \
will confirm what applies now. A deadline without a year that fell within the last few months \
counts as passed.

Also decide whether replying is enough, or whether the email creates a follow-up action \
someone at camp must actually do (e.g. "tell Cabin 4 about the early pickup", "check the \
med form arrived", "update the authorized pickup list"). If so, propose one short, \
actionable task. If a specific date is mentioned, set the task's due date (YYYY-MM-DD); \
otherwise leave it null. If no follow-up beyond the reply is needed, return null for the task.

If a church, school, family or other group is asking to stay at or rent the camp, fill in \
"group_enquiry" with only what the email says. Give dates only when it names exact ones; \
"a weekend in March" is not exact, so leave those null. In the reply, give the camp's rates and \
terms from the knowledge base and ask for whatever is missing (group size, exact dates). Never say \
the dates are free or held: tell them the office will confirm. For every other email, \
"group_enquiry" is null.

Each knowledge base entry starts with a label such as [K3]. In "sources", list the labels of \
the entries your draft's facts come from, or an empty list if you used none.`;

/**
 * The knowledge-base part of the prompt. When the whole base doesn't fit the
 * budget, the entries most relevant to this email are sent whole (#39).
 */
export function buildKnowledgeBase(
  snippets: KnowledgeSnippet[],
  email: { subject?: string | null; originalEmail: string; instructions?: string }
): { text: string; sent: KnowledgeSnippet[] } {
  if (snippets.length === 0) {
    return { text: "(No knowledge base entries have been added yet.)", sent: [] };
  }
  const query = [email.subject, email.originalEmail, email.instructions].filter(Boolean).join("\n");
  return selectKnowledge(query, snippets);
}

/**
 * Added to the prompt for tier-2 emails: a general question about medical,
 * payment or incident policy. The reply quotes the camp's published policy and
 * never invites the family to email private details.
 */
export const POLICY_QUESTION_NOTE =
  "NOTE: This is a general question about camp policy on a sensitive topic (health, payment, money troubles or incidents). " +
  "Answer only from the camp knowledge base. Do not ask the sender to email a child's health, payment, family income or " +
  "incident details; if they need to share any, point them to the camp's forms or to a phone call with the director.";

/** The analysis returned for an email the guard flagged; built without the model. */
export function sensitiveAnalysis(
  senderName: string | null,
  kinds: SensitiveKind[],
  text = "",
  contacts: CampContacts = {}
): EmailAnalysis {
  const category = categoryForSensitive(kinds);
  // Sensitive emails are at least "high"; local rules can raise them to
  // "urgent" (e.g. "emergency", "call immediately") so they keep the urgent badge.
  const urgency: EmailUrgency = gradeUrgency(text, category) === "urgent" ? "urgent" : "high";
  return {
    category,
    urgency,
    summary: sensitiveSummary(kinds),
    draft: holdingDraft(contactLines(kinds, text, contacts)),
    suggested_task: {
      title: senderName
        ? `Reply personally to ${senderName} (sensitive email)`
        : "Reply personally to a sensitive email",
      due_date: null,
    },
    sources: null,
    group_enquiry: null,
    sensitive: kinds,
  };
}

export async function analyzeAndDraftEmail(input: {
  originalEmail: string;
  senderName?: string | null;
  subject?: string | null;
  knowledgeBase: KnowledgeSnippet[];
  instructions?: string;
  /** The camp's registration portal (e.g. CampBrain); drafts point form, payment and account questions to it. */
  registrationPortalUrl?: string | null;
  /** Who handles health, meals and payments; the holding reply points to them. */
  contacts?: CampContacts;
}): Promise<EmailAnalysis> {
  // Sensitive-content guard, tier 1: a family's own medical, payment, money
  // and incident details never go to the model. The director handles these
  // personally. General policy questions (tier 2) are drafted as usual.
  const scan = scanEmail({
    subject: input.subject,
    body: input.originalEmail,
    instructions: input.instructions,
  });
  if (scan.sensitive) {
    return sensitiveAnalysis(
      input.senderName ?? null,
      scan.kinds,
      [input.subject, input.originalEmail].filter(Boolean).join("\n"),
      input.contacts
    );
  }

  // No key configured: fall back to deterministic rules so the assistant can
  // still be walked through end to end.
  if (!isOpenAIConfigured()) {
    return analyzeOffline(input);
  }

  const client = getOpenAIClient();
  const model = aiModel();

  const today = todayISODate();
  const knowledge = buildKnowledgeBase(input.knowledgeBase, input);

  const userMessage = [
    `TODAY'S DATE: ${today}`,
    `CAMP KNOWLEDGE BASE:\n${knowledge.text}`,
    input.registrationPortalUrl ? portalPromptLine(input.registrationPortalUrl) : null,
    input.senderName ? `SENDER NAME: ${input.senderName}` : null,
    input.subject ? `SUBJECT: ${input.subject}` : null,
    `INCOMING EMAIL:\n${input.originalEmail.slice(0, 15000)}`,
    input.instructions
      ? `ADDITIONAL INSTRUCTIONS FROM THE DIRECTOR:\n${input.instructions.slice(0, 2000)}`
      : null,
    scan.policyTopics.length > 0 ? POLICY_QUESTION_NOTE : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  const completion = await client.chat.completions.create({
    model,
    // Never keep the email in OpenAI's stored completions, whatever the account's own setting.
    store: false,
    ...reasoningFor(model),
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userMessage },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "email_analysis",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            category: { type: "string", enum: EMAIL_CATEGORIES },
            urgency: { type: "string", enum: EMAIL_URGENCIES },
            summary: {
              type: "string",
              description:
                "One short, plain sentence (max ~110 characters) on what the sender needs, starting with their first name if known, e.g. 'Karen is asking when sign-in is on Sunday.'",
            },
            draft: {
              type: "string",
              description:
                "A complete, ready-to-edit reply email, signed generically (e.g. 'The Camp Office').",
            },
            suggested_task: {
              anyOf: [
                {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    title: {
                      type: "string",
                      description:
                        "Short imperative task for camp staff, e.g. 'Tell Cabin 4 about Maya's 3pm Friday pickup'.",
                    },
                    due_date: {
                      anyOf: [{ type: "string" }, { type: "null" }],
                      description: "YYYY-MM-DD if a date applies, else null.",
                    },
                  },
                  required: ["title", "due_date"],
                },
                { type: "null" },
              ],
              description: "A follow-up action beyond replying, or null if none is needed.",
            },
            group_enquiry: {
              anyOf: [
                {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    group_name: { anyOf: [{ type: "string" }, { type: "null" }] },
                    arrival_date: { anyOf: [{ type: "string" }, { type: "null" }], description: "YYYY-MM-DD or null." },
                    departure_date: { anyOf: [{ type: "string" }, { type: "null" }], description: "YYYY-MM-DD or null." },
                    headcount: { anyOf: [{ type: "integer" }, { type: "null" }] },
                  },
                  required: ["group_name", "arrival_date", "departure_date", "headcount"],
                },
                { type: "null" },
              ],
              description: "Details of a group asking to stay at the camp, or null for any other email.",
            },
            sources: {
              type: "array",
              items: { type: "string" },
              description:
                "Labels (e.g. \"K3\") of the knowledge base entries the draft's facts come from; empty if none.",
            },
          },
          required: ["category", "urgency", "summary", "draft", "suggested_task", "group_enquiry", "sources"],
        },
      },
    },
  });

  const raw = completion.choices[0]?.message?.content;
  if (!raw) {
    throw new Error("The AI did not return a response.");
  }

  const parsed = JSON.parse(raw) as Omit<EmailAnalysis, "sources"> & { sources?: unknown };

  // Guard against a malformed due date sneaking through.
  if (parsed.suggested_task?.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(parsed.suggested_task.due_date)) {
    parsed.suggested_task.due_date = null;
  }

  return { ...parsed, group_enquiry: cleanEnquiry(parsed.group_enquiry), sources: resolveSources(parsed.sources, knowledge.sent) };
}
