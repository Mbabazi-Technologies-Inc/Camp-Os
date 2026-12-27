// A deterministic stand-in for the AI, used when no OpenAI key is set so the
// email assistant can still be demonstrated end to end. It applies the same
// rule the real prompt does: only state what the knowledge base supports.

import type { EmailCategory, EmailUrgency } from "@/lib/supabase/database.types";
import { readEnquiryOffline, type GroupEnquiry } from "@/lib/enquiry";
import { formatDateRange, todayISODate } from "@/lib/dates";
import type { EmailAnalysis, KnowledgeSnippet } from "./email";
import { isPortalTopic, portalSentence } from "@/lib/registration-portal";

const CATEGORY_HINTS: { category: EmailCategory; words: string[] }[] = [
  { category: "pickup", words: ["pickup", "pick up", "pick-up", "drop off", "dropoff", "collect", "early"] },
  { category: "medical", words: ["medication", "medicine", "allergy", "allergies", "epipen", "inhaler", "nurse", "sick", "ill", "injury", "fever"] },
  { category: "behavior", words: ["behaviour", "behavior", "homesick", "bully", "fight", "upset", "crying", "discipline"] },
  { category: "billing", words: ["invoice", "payment", "refund", "deposit", "fee", "charge", "receipt", "cost", "price", "balance", "instalment", "installment", "discount"] },
  { category: "logistics", words: ["bus", "packing", "pack", "what to bring", "schedule", "transport", "trip", "overnight", "laundry"] },
];

const URGENT_WORDS = ["urgent", "emergency", "asap", "immediately", "right away", "hospital"];
const SOON_WORDS = ["today", "tonight", "tomorrow", "this morning", "this afternoon"];

// Whole words only: "ill" must not match "will", nor "fee" match "feel".
function hasWord(lower: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z])${escaped}(s|es)?($|[^a-z])`).test(lower);
}

function categorize(text: string): EmailCategory {
  const lower = text.toLowerCase();
  for (const { category, words } of CATEGORY_HINTS) {
    if (words.some((word) => hasWord(lower, word))) return category;
  }
  return "general";
}

export function gradeUrgency(text: string, category: EmailCategory): EmailUrgency {
  const lower = text.toLowerCase();
  if (URGENT_WORDS.some((w) => hasWord(lower, w))) return "urgent";
  if (category === "medical") return "high";
  if (SOON_WORDS.some((w) => hasWord(lower, w))) return "high";
  if (category === "pickup" || category === "billing") return "medium";
  return "low";
}

/** What the sender wants, in their own words: their first question if they ask one. */
function firstSentence(text: string): string {
  const body = text
    .trim()
    .replace(/^(hi|hello|hey|good morning|good afternoon|dear)\b[^.,!?\n]*[.,!?\n]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = body.split(/(?<=[.!?])\s/);
  const found = sentences.find((s) => s.endsWith("?")) ?? sentences[0] ?? body;
  const sentence = found.charAt(0).toUpperCase() + found.slice(1);
  return sentence.length > 150 ? `${sentence.slice(0, 147)}...` : sentence;
}

// Different ways families ask about the same thing. An email and a knowledge
// base entry that share a topic match even when they share no words.
const TOPICS: Record<string, string[]> = {
  arrival: ["sign in", "check in", "arrive", "arrival", "drop off", "dropoff"],
  pickup: ["pickup", "pick up", "pick her up", "pick him up", "pick them up", "sign out", "check out"],
  early: ["early", "earlier", "appointment"],
  packing: ["pack", "packing", "what to bring", "should bring", "bring to camp"],
  medication: ["medication", "medicine", "med", "epipen", "inhaler", "prescription", "allergy", "allergies"],
  refund: ["refund", "cancel", "cancellation"],
  payment: ["balance", "instalment", "installment", "payment", "pay", "deposit"],
  sibling: ["sibling", "brother", "sister"],
  devices: ["phone", "phones and electronics", "electronics", "tablet", "ipad", "smart watch"],
  cabin: ["cabin request", "friend request", "same cabin", "share a cabin", "bunk", "with her friend", "with his friend", "with their friend"],
  registration: ["registration open", "register", "sign up", "signup"],
  rental: ["rental", "rent", "book the lodge", "group booking", "retreat", "our group", "youth group"],
};

function topicsIn(text: string): Set<string> {
  const lower = text.toLowerCase().replace(/[-\u2010-\u2015]/g, " ");
  const found = new Set<string>();
  for (const [topic, phrases] of Object.entries(TOPICS)) {
    if (phrases.some((phrase) => hasWord(lower, phrase))) found.add(topic);
  }
  return found;
}

/**
 * Knowledge base entries that answer the email, best first. An entry counts
 * only when its title is about something the email asks. Sharing ordinary words
 * is not enough: a wrong answer is worse than "let me confirm".
 */
function relevantEntries(text: string, knowledgeBase: KnowledgeSnippet[]): KnowledgeSnippet[] {
  const lower = text.toLowerCase();
  const asked = topicsIn(text);
  const words = [...new Set(lower.replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 4))];

  const scored = knowledgeBase
    .map((entry) => {
      const topics = [...topicsIn(entry.title.replace(/registration opens/i, "registration open"))];
      const shared = topics.filter((topic) => asked.has(topic)).length;
      const title = entry.title.toLowerCase();
      const content = entry.content.toLowerCase();
      const titleWords = words.filter((w) => hasWord(title, w)).length;
      const contentWords = words.filter((w) => hasWord(content, w)).length;
      const onTopic = shared > 0 || titleWords >= 2;
      return { entry, score: onTopic ? shared * 5 + titleWords * 2 + contentWords : 0 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.score ?? 0;
  return scored
    .filter(({ score }) => score >= best * 0.6)
    .slice(0, 2)
    .map(({ entry }) => entry);
}

function greetingName(senderName?: string | null): string {
  const first = senderName?.trim().split(/\s+/)[0];
  return first ? `Hi ${first},` : "Hello,";
}

function suggestTask(text: string, category: EmailCategory, senderName?: string | null): EmailAnalysis["suggested_task"] {
  const lower = text.toLowerCase();
  const who = senderName?.trim().split(/\s+/)[0] ?? "the sender";

  if (category === "pickup") {
    return { title: `Tell the cabin staff about ${who}'s pickup change`, due_date: null };
  }
  if (category === "medical") {
    return { title: `Check the camp nurse has what she needs for ${who}'s request`, due_date: null };
  }
  if (category === "billing") {
    return { title: `Check the office records before replying to ${who}`, due_date: null };
  }
  if (lower.includes("confirm") || lower.includes("let me know") || lower.includes("get back")) {
    return { title: `Follow up with ${who}`, due_date: null };
  }
  return null;
}

/** The line that moves a booking on: what we've understood, and what we still need. */
function enquiryLine({ arrival_date, departure_date, headcount }: GroupEnquiry): string {
  const have = [
    headcount ? `${headcount} people` : null,
    arrival_date ? `${departure_date ? "" : "arriving "}${formatDateRange(arrival_date, departure_date).replace(" - ", " to ")}` : null,
  ].filter(Boolean);
  const need = [
    arrival_date ? (departure_date ? null : "the day you'd leave") : "the exact dates you'd like",
    headcount ? null : "how many people you expect",
  ].filter(Boolean);
  const noted = have.length ? `I've noted ${have.join(", ")}. ` : "";
  return need.length
    ? `${noted}Could you tell me ${need.join(" and ")}? Then I can check the calendar for you.`
    : `${noted}I'll check the calendar and confirm whether those dates are open.`;
}

export function analyzeOffline(input: {
  originalEmail: string;
  senderName?: string | null;
  subject?: string | null;
  knowledgeBase: KnowledgeSnippet[];
  instructions?: string;
  registrationPortalUrl?: string | null;
}): EmailAnalysis {
  const text = `${input.subject ?? ""} ${input.originalEmail}`;
  const category = categorize(text);
  const urgency = gradeUrgency(text, category);
  const matches = relevantEntries(text, input.knowledgeBase);
  const enquiry = readEnquiryOffline(text, todayISODate(), input.senderName);

  const paragraphs: string[] = [greetingName(input.senderName)];
  paragraphs.push("Thank you for getting in touch.");

  if (matches.length > 0) {
    paragraphs.push(
      ...matches.map((entry) => entry.content.split(/(?<=[.!?])\s/).slice(0, 2).join(" "))
    );
  } else {
    paragraphs.push(
      "I want to make sure I give you the right details rather than guess, so let me confirm the specifics and come back to you shortly."
    );
  }

  if (enquiry) paragraphs.push(enquiryLine(enquiry));
  // A group asking about rates or a deposit isn't a family with an account.
  if (!enquiry && input.registrationPortalUrl && (category === "billing" || isPortalTopic(text))) {
    paragraphs.push(portalSentence(input.registrationPortalUrl));
  }

  if (input.instructions) {
    paragraphs.push(input.instructions.trim());
  }

  paragraphs.push("Warmly,\nThe Camp Office");

  return {
    category,
    urgency,
    summary: firstSentence(input.originalEmail),
    draft: paragraphs.join("\n\n"),
    // A booking is the follow-up for a group; a task as well would be noise.
    suggested_task: enquiry ? null : suggestTask(text, category, input.senderName),
    group_enquiry: enquiry,
    sources: matches.map((entry) => ({ id: entry.id ?? null, title: entry.title })),
  };
}
