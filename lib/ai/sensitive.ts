// Sensitive-content guard for inbound email.
//
// Camp AI guidance (e.g. UltraCamp's "AI makes drafts. Humans press send.")
// says a family's medical, payment and incident/discipline details must never
// go into AI tools. Before an email reaches the model we scan it locally.
//
// Two tiers:
//   Tier 1, "Sensitive: handle personally": the email carries a specific
//     person's own details (a child's allergy, a card number, what happened to
//     a named camper last night). No model draft is written and the email is
//     not sent to OpenAI.
//   Tier 2, normal drafting: general policy questions that the camp's own
//     handbook answers ("How is medication handled?", "Do campers need an
//     EpiPen?"). Camps publish these answers, so refusing to draft them would
//     remove most of the pre-season time saving.
//
// Payment numbers are always tier 1. For medical and incident topics, the
// email is tier 1 when it also points at a particular person or event: "my
// son", he/she/his/her, a first name next to a verb ("Sam has", "was Leo"),
// "I have", or a time reference ("last night", "on Saturday"). A few incident
// words (police, abuse, sent home, ...) are always tier 1. A family's own money
// troubles (a lost job, Ontario Works, their income) follow the same split:
// telling is tier 1, asking how fee help works is tier 2. When in doubt the
// scan errs towards tier 1: a false positive costs one hand-written reply, a
// false negative sends a child's details to a third party.

import type { EmailCategory } from "@/lib/supabase/database.types";

export type SensitiveKind = "medical" | "payment" | "incident" | "hardship";

export interface SensitiveScan {
  /** Tier 1: keep away from the model; the director replies personally. */
  sensitive: boolean;
  kinds: SensitiveKind[];
  /**
   * Sensitive topics mentioned only as a general policy question (tier 2).
   * These are drafted normally from the knowledge base.
   */
  policyTopics: SensitiveKind[];
}

export const SENSITIVE_LABEL = "Sensitive: handle personally";

const MEDICAL_PATTERNS: RegExp[] = [
  /\b(dose|doses|dosage|dosing)\b/i,
  /\ballerg(y|ies|ic)\b/i,
  /\banaphyla(xis|ctic)\b/i,
  /\bepi-?pens?\b/i,
  /\binhalers?\b/i,
  /\binsulin\b/i,
  /\bdiabet(es|ic)\b/i,
  /\bmedications?\b/i,
  /\bmedicines?\b/i,
  // Treatment classes and common named medicines: "on antibiotics" discloses
  // a treatment as plainly as "on medication".
  /\b(meds|antibiotics?|antihistamines?|steroids?|painkillers?|pain relievers?|ibuprofen|acetaminophen|paracetamol|tylenol|advil|motrin|benadryl|claritin|zyrtec|ritalin|adderall|melatonin|amoxicillin|penicillin)\b/i,
  /\b(tonsillitis|bronchitis|pneumonia|chicken ?pox|measles|mumps|mono(nucleosis)?|ear infections?|uti|eczema|psoriasis|scoliosis)\b/i,
  /\bprescri(ption|ptions|bed)\b/i,
  /\bdiagnos(is|ed|es)\b/i,
  /\bseizures?\b/i,
  /\bepilep(sy|tic)\b/i,
  /\binjur(y|ies|ed)\b/i,
  /\bconcussion\b/i,
  /\bmental health\b/i,
  /\btherap(y|ist)\b/i,
  // Common conditions and symptoms parents name directly.
  /\basthma(tic)?\b/i,
  /\b(fever|feverish|vomit(s|ed|ing)?|throwing up|nause(a|ous)|diarrh(o)?ea|rash|hives|migraines?|headaches?)\b/i,
  /\b(sick|ill|unwell|flu|covid|strep|infection|infected|lice|pink ?eye|stomach bug)\b/i,
  /\b(broken|fractured?|sprained)\s+(\w+\s+)?(arm|leg|wrist|ankle|finger|toe|bone|nose|collarbone|foot|hand|rib)s?\b/i,
  /\bbroke\s+(his|her|their|my)\s+\w+/i,
  /\b(stitches|surgery|hospital(i[sz]ed)?|emergency room)\b/i,
  /\b(adhd|autis(m|tic)|anxiety|anxious|depress(ion|ed)|ocd|ptsd|eating disorder|panic attacks?)\b/i,
  /\b(celiac|coeliac|crohn'?s|epipen|wheelchair|disabilit(y|ies)|hearing aid|bed-?wetting|enuresis|pregnan(t|cy))\b/i,
  /\b(health|medical)\s+(condition|conditions|issue|issues|history|needs?)\b/i,
];

const INCIDENT_PATTERNS: RegExp[] = [
  /\bincidents?\b/i,
  /\bdisciplin(e|ed|ary)\b/i,
  /\bbull(y|ied|ying)\b/i,
  /\bfight(s|ing)?\b/i,
];

/** Incident words that describe a specific event even without a name. */
const ALWAYS_PERSONAL_INCIDENT_PATTERNS: RegExp[] = [
  /\bsuspended\b/i,
  /\bexpelled\b/i,
  /\bassault(ed)?\b/i,
  /\babuse(d)?\b/i,
  /\bharass(ed|ment)\b/i,
  /\bpolice\b/i,
  /\bsent home\b/i,
];

/**
 * A family's money troubles. Asking about help with fees ("Do you offer
 * financial assistance?") is not on the list: that is an everyday question.
 */
const HARDSHIP_PATTERNS: RegExp[] = [
  // Work: "lost my job", "was laid off", "his hours were cut". "Out of work" needs a
  // person before it, because "I get out of work at 5" is a pickup time.
  /\b(lost|losing|lose)\s+(my|his|her|our|their|a)\s+([\w-]+\s+)?(jobs?|work|income)\b/i,
  /\b(laid[- ]off|let go from|lay-?offs?|job loss|unemploy(ed|ment)|between jobs)\b/i,
  /\b(been|am|are|is|was|were|i'?m|he'?s|she'?s|we'?re|currently)\s+out of work\b/i,
  /\b(hours|shifts|wages|pay|salary)\s+(were|was|got|have been|has been|are being)\s+(cut|reduced)\b/i,
  /\b(on|receiving|collecting|getting)\s+(EI|employment insurance)\b/i,
  // Public assistance. Bare "welfare" is left out: camps write about animal and child welfare.
  /\b(ontario works|odsp|disability support program|social assistance)\b/i,
  /\bon\s+(welfare|disability|(a\s+)?(low|fixed|limited|single|reduced)[- ]income)\b/i,
  /\b(use|using|used|rely on|relying on|going to)\s+(the|a|our local)\s+food bank\b/i,
  // Not being able to pay. "Can't afford to miss it" is a figure of speech.
  /\b((can'?t|cannot|couldn'?t|won'?t be able to|unable to|not able to|don'?t think (we|i) can|struggl\w+ to|hard to)\s+([a-z]+\s+){0,2}?afford|than\s+(we|i)\s+can\s+(\w+\s+)?afford)\b(?!\s+to\s+(miss|lose|wait|be)\b)/i,
  /\b(can'?t|cannot|unable to|struggl\w+ to)\s+pay\s+(for\s+)?(it\s+|this\s+)?(the\s+|in\s+)?(full|whole|entire|all)\b/i,
  /\b(money|cash|finances|family budget|household budget)(\s+(is|are|has been|have been|got|will be)|'s)\s+([a-z]+\s+){0,2}?(tight|short|stretched)\b/i,
  /\b(financially\s+(tight|difficult|hard|strained|struggling)|(tight|struggl\w+|difficult|hard|(tough|hard|difficult|rough)\s+(year|time|month|winter))\s+financially|struggl\w+\s+with\s+(money|bills|the cost|rent))\b/i,
  /\bfinancial\s+(hardships?|difficult(y|ies)|troubles?|struggles?|problems?|stress|situation|circumstances|crisis)\b/i,
  /\b(behind on\s+(\w+\s+)?(rent|bills|mortgage|payments)|bankrupt(cy)?|evict(ed|ion)|foreclosure|paych(eck|eque) to paych(eck|eque)|(in|into)\s+(serious\s+|heavy\s+)?debt|our debts?|my debts?)\b/i,
  // Income as this family's own fact.
  /\b(my|our|his|her|their)\s+([\w-]+\s+){0,2}income\b(?!\s+tax)/i,
  /\bincome\s+(has\s+|have\s+)?(dropped|fell|fallen|went down|gone down|decreased|been cut|was cut|is down)\b/i,
  /\b(no income|(low|single|fixed)[- ]income\s+(family|families|household|households|home|parents?))\b/i,
  /\bchild support\b/i,
  // Softer ways of saying it, from public interviews and thank-you letters. A list
  // like this misses most new wordings (see docs/decisions/0007), so /privacy says so.
  /\bimpossible\s+(for\s+(us|me)\s+)?to\s+afford\b/i,
  /\b(not|\w+n'?t)\s+(have\s+been|be|been)\s+able\s+to\s+afford\b/i,
  /\b(mak(e|ing)\s+ends\s+meet|financial\s+burden|burden\s+of\s+(\w+\s+){0,2}(expenses|costs?|bills|fees?))\b/i,
  /\b(one|1)[- ]income\s+(family|families|household|households|home)\b/i,
  /\b(down to|on|only|just|have|with)\s+(just\s+|only\s+)?(one|1)\s+income\b/i,
  /\b(we|i)\s+(just\s+|really\s+|simply\s+)?(can'?t|cannot|couldn'?t|won'?t be able to)\s+(\w+\s+)?swing\s+(it|this|that|both|camp)\b/i,
  /\b(don'?t|do not|didn'?t|won'?t|can'?t)\s+(\w+\s+)?have\s+(the|enough|any)\s+(\w+\s+)?(money|funds)\b/i,
  /\b(we|i)\s+(can|could)\s+(only|just|barely|hardly)\s+(\w+\s+)?afford\b/i,
  /\btimes\s+(are|have been|got)\s+(\w+\s+)?(hard|tough|difficult|tight)\b/i,
];

/** Phrases that mean money trouble only when the email is also about the fee. */
const HARDSHIP_WITH_FEE_PATTERNS: RegExp[] = [
  /\b(can'?t|cannot|couldn'?t|won'?t be able to)\s+(\w+\s+)?swing\b(?!\s+(a|the|his|her|their)\s+(\w+\s+)?(bat|racket|racquet|club|axe)\b)/i,
  // "I'm not working on Friday" is about a pickup, not about work.
  /\b(husband|wife|spouse|partner|i|we|he|she)('?m|'?s|'?re|\s+am|\s+is|\s+are)?\s*(\s(not|currently not)|\s?(is|are)n'?t)\s+(currently\s+)?working\b(?!\s+(on|with|out|that|this|today|tomorrow|until|late|weekends?|(mon|tues|wednes|thurs|fri|satur|sun)day)\b)/i,
  /\b(haven'?t|have not|hasn'?t|has not|can'?t|cannot|couldn'?t)\s+(yet\s+)?(found|find|been able to find)\s+(a\s+|any\s+)?(\w+\s+)?(work|jobs?)\b/i,
  /\btoo\s+(much|expensive|high|steep|pricey|costly)\s+for\s+(us|me|our family|my family|our household)\b/i,
  /\ba\s+(\w+\s+)?(stretch|strain|struggle)\s+(for|on)\s+(us|me|our|my)\b/i,
  /\b(we|i)('re|'m|\s+are|\s+am|\s+have been|'ve been)\s+(\w+\s+)?(struggling|stretched)\b(?!\s+(to\s+(find|open|log|load|see|fill|complete|download|decide)|with\s+(the|your|this)\s+(\w+\s+)?(form|portal|website|site|page|login|link))\b)/i,
  /\b(been\s+|am\s+|i'?m\s+|is\s+|he'?s\s+|she'?s\s+)off\s+work\s+(since|because|due)\b/i,
  /\b(my|our|his|her)\s+(\w+'?s\s+)?(contract|job|position)\s+(\w+\s+)?(ended|ends|ending|was cut|is ending|was eliminated)\b/i,
  /\b(rent|mortgage|bills|groceries)\s+(\w+\s+)?(went up|gone up|going up|increased|doubled)\b/i,
  /\b(may|might|will|would)\s+not\s+be\s+able\s+to\s+send\s+(both|him|her|them|our|my|the\s+(kids|children|boys|girls))\b/i,
];
// Bare "pay" is left out: "do you pay counsellors?" comes from a job seeker.
const FEE_WORDS =
  /\b(fees?|costs?|prices?|priced|tuition|deposit|afford|payments?|instal?ments?|discount|subsid(y|ies)|bursar(y|ies)|financial(ly)?|expensive|pay\s+(for|later|in|over|less|the|it|monthly))\b/i;

/** A family's budget. A school or church asking about a trip has one too. */
const BUDGET_PATTERNS: RegExp[] = [
  /\b(out of|outside( of)?|beyond|over|above|not in|isn'?t in|more than)\s+(our|my|the)\s+(\w+\s+)?budget\b/i,
  /\b(tight|limited|strict|small|stretched)\s+(\w+\s+)?budget\b/i,
  /\bbudget('s|\s+(is|has been|got|gets|will be))\s+(\w+\s+){0,2}?(tight|limited|stretched|small)\b/i,
];
const GROUP_BOOKING =
  /\b(our|my|the|a|for)\s+([\w-]+\s+){0,2}(school|class|church|youth group|group|team|troop|congregation|club|organi[sz]ation|non-?profit|company|students)\b/i;

/**
 * Income figures and proof of income. "Do I need to send a Notice of Assessment?"
 * asks how applying works, so these need a statement or an amount, not just an "I".
 */
const INCOME_PROOF_PATTERNS: RegExp[] = [
  /\b(household|family|annual|yearly|net|gross|combined|total|taxable)\s+income\b(?!\s+tax)/i,
  /\bnotices?\s+of\s+(re)?assessment\b/i,
  /\b(pay\s?(stubs?|slips?)|proof of income)\b/i,
  // Only when one is being sent: "a receipt for my tax return" is an everyday request.
  /\b(attach\w*|enclos\w*|here (is|are)|sending)\s+([\w']+\s+){0,3}(tax returns?|T4s?)\b/i,
];
/** "income is $31,000", "income of about 45k". */
const INCOME_AMOUNT = /\bincome\b[^.!?\n]{0,40}?(\$\s?\d|\b\d{2,3},\d{3}\b|\b\d{5,6}\b|\b\d{2,3}\s?k\b)/i;

/** A family change that is private once money is part of the same email. */
const FAMILY_CHANGE =
  /\b((going|went|gone) through\s+(a|my|our|the)\s+([\w-]+\s+)?(separation|divorce)|(my|our|the|recent|a)\s+(separation|divorce)|(recently|newly|i am|i'?m|we are|we'?re)\s+(now\s+|recently\s+|newly\s+|just\s+)?(separated|divorced|widowed)|my ex\b|(husband|wife|spouse|partner)\s+(left|died|passed away)|single\s+(mom|mum|mother|dad|father|parent))\b/i;
const MONEY_WORDS =
  /\b(money|afford|pay|paying|payments?|instal?ments?|fees?|cost|costs|financial(ly)?|subsid(y|ies)|bursar(y|ies)|discount|assistance)\b/i;

const FAMILY_NOUNS =
  "son|sons|daughter|daughters|child|children|kid|kids|boy|boys|girl|girls|twins|camper|campers|grandson|granddaughter|niece|nephew|stepson|stepdaughter";

const OWN_FAMILY = new RegExp(`\\b(my|our)\\s+(\\w+\\s+)?(${FAMILY_NOUNS}|family|husband|wife|household)\\b`, "i");

/** The money-trouble phrases that count for this email. */
function hardshipPatternsFor(text: string): RegExp[] {
  const patterns = [...HARDSHIP_PATTERNS];
  if (FEE_WORDS.test(text)) patterns.push(...HARDSHIP_WITH_FEE_PATTERNS);
  if (!GROUP_BOOKING.test(text) || OWN_FAMILY.test(text)) patterns.push(...BUDGET_PATTERNS);
  return patterns;
}

/** Signs the email is about a particular person rather than camp policy. */
const PERSONAL_PATTERNS: RegExp[] = [
  new RegExp(`\\b(my|our)\\s+(\\w+\\s+)?(${FAMILY_NOUNS})\\b`, "i"),
  /\b(he|she|him|his|her|hers|himself|herself)\b/i,
  /\bI\s+(have|had|am|was|take|took|need|use|got|suffer|struggle)\b/i,
  /\b(I'm|im|I've|ive)\b/i,
  /\bwe\s+(both\s+|all\s+)?(have|had|are|were|take|took|need|carry|got|suffer|struggle)\b/i,
  /\b(we're|we've)\b/i,
  /\bmy\s+(allerg|medic|inhaler|epi|insulin|diagnos|condition|prescription|doctor|therap)/i,
];

/**
 * "my asthma", "my son's anxiety", "our youngest's diabetes": a possessive
 * followed within three words by any medical term in MEDICAL_PATTERNS.
 */
function possessiveMedical(text: string): boolean {
  for (const match of text.matchAll(/\b(my|our)\s+((?:[\w']+\s+){0,2}[\w'-]+)/gi)) {
    if (MEDICAL_PATTERNS.some((re) => re.test(match[2]))) return true;
  }
  return false;
}

/** A specific moment, which makes a medical or incident mention an event. */
const EVENT_TIME_PATTERNS: RegExp[] = [
  /\b(yesterday|last night|this morning|this afternoon|tonight|earlier today)\b/i,
  /\b(last|this)\s+(week|weekend|session)\b/i,
  /\bon\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
];

/** Capitalised words that are not first names. */
const NOT_NAMES = new Set(
  (
    "a an the this that these those there here it its i we you your our my they them their " +
    "he she his her what when where why who whom which how is are was were do does did can could " +
    "will would should shall may might must has have had if and or but so also please thanks " +
    "thank hi hello hey dear yes no ok okay just any all every each some camp campers camper " +
    "staff counsellor counselor counsellors counselors director office parents parent family " +
    "families everyone someone anyone nobody kids children cabin session summer week weekend " +
    "monday tuesday wednesday thursday friday saturday sunday january february march april june " +
    "july august september october november december epipen epipens tylenol advil benadryl " +
    "nurse health"
  ).split(" ")
);

const NAME_THEN_VERB =
  /\b([A-Z][a-z]{1,20})(?:'s\b|\s+(?:has|had|is|was|needs|needed|takes|took|carries|got|gets|will|can't|cannot|isn't|wasn't|says|said|uses|felt|feels|fell|hurt|broke)\b)/g;
const VERB_THEN_NAME = /\b(?:was|is|did|does|has|had|get|got)\s+([A-Z][a-z]{1,20})\b/g;

/** "Regarding Alex:", "about Mia," and the like. */
const NAME_AFTER_INTRO = /\b(?:about|regarding|re|for|with)\s*:?\s+([A-Z][a-z]{1,20})\b/g;
/** Any capitalised word inside a sentence (not right after . ! ? or a line start). */
const MID_SENTENCE_CAPITAL = /(?<![.!?]\s*|^\s*)(?<=\s)([A-Z][a-z]{1,20})\b/gm;

/** Gender-neutral disclosures: "they have asthma", counted only when a name is also present. */
const THEY_DISCLOSURE =
  /\bthey\s+(have|has|had|carry|carries|take|takes|need|needs|were diagnosed|are allergic|get|gets|suffer|struggle)\b/i;

function hasNameCandidate(text: string): boolean {
  for (const match of text.matchAll(MID_SENTENCE_CAPITAL)) {
    if (!NOT_NAMES.has(match[1].toLowerCase())) return true;
  }
  return false;
}

function mentionsFirstName(text: string): boolean {
  if (THEY_DISCLOSURE.test(text) && hasNameCandidate(text)) return true;
  for (const re of [NAME_THEN_VERB, VERB_THEN_NAME, NAME_AFTER_INTRO]) {
    for (const match of text.matchAll(re)) {
      if (!NOT_NAMES.has(match[1].toLowerCase())) return true;
    }
  }
  return false;
}

/** Curly quotes become straight ones so "Ava’s" reads the same as "Ava's". */
export function normalizeQuotes(text: string): string {
  return (
    text
      .replace(/[\u2018\u2019\u201B\u2032\u02BC]/g, "'")
      .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
      // Runs of spaces, tabs and non-breaking or thin spaces become one space,
      // so "5  mg" or a pasted "5\u00A0mg" reads like "5 mg" to every pattern.
      // Newlines are kept: they separate sentences.
      .replace(/[ \t\u00A0\u2007\u2009\u202F]+/g, " ")
  );
}

/**
 * Ways of opening a question that say nothing about the sender's own health,
 * e.g. "I have a question about…" or "I'm writing to ask…". Removed before
 * looking for "I have" / "I'm" so they don't make a policy question tier 1.
 */
const GENERIC_INTROS: RegExp[] = [
  /\b(I|we)\s+(have|had)\s+(a|an|some|one|two|three|a few|a couple of|few)\s+((quick|general|small|short|simple|follow-up|more)\s+)*(question|questions|query|queries|inquiry|enquiry)\b/gi,
  /\b(I\s+am|I\s+was|I'm|im|we\s+are|we're)\s+(writing|wondering|curious|reaching out|emailing)\s+(to ask|to find out|to check|about|if|whether|how|what|when|regarding)\b/gi,
  /\b(I|we)\s+(need|wanted|want|would like)\s+to\s+(know|ask|find out|check|confirm|understand)\b/gi,
];

/** True when the text points at a particular person or event. */
export function isPersonal(raw: string): boolean {
  let text = normalizeQuotes(raw);
  for (const re of GENERIC_INTROS) text = text.replace(re, " ");
  return (
    PERSONAL_PATTERNS.some((re) => re.test(text)) ||
    possessiveMedical(text) ||
    EVENT_TIME_PATTERNS.some((re) => re.test(text)) ||
    mentionsFirstName(text)
  );
}

/** Card security-code labels, shared by the topic, supplied-value and year checks. */
const SECURITY_CODE_LABELS = "cvv2?|cvc2?|cid|security code";

const BANKING_PATTERNS: RegExp[] = [
  /\b(bank|chequing|checking|savings)\s+account\s+(number|no\.?|#)/i,
  // "account number" on its own is a payment topic; whether a value was
  // supplied ("My account number is 1234567.") is decided by the statement and
  // supplied-number checks, like the other banking topics.
  /\baccount\s+(number|no\.?|#)/i,
  /\b(transit|routing|institution)\s+(number|no\.?|#)/i,
  /\biban\b/i,
  /\bswift\s+code\b/i,
  /\bsort\s*code\b/i,
  new RegExp(`\\b(${SECURITY_CODE_LABELS})\\b`, "i"),
  /\bcard\s+(number|no\.?|#)\b/i,
  // PINs: "debit card PIN", "bank PIN", or "PIN is 8426". Not "safety pin".
  /\b(debit|credit|bank|banking|card|atm)\s+(card\s+)?pins?\b/i,
  /\bpin\s*(number|code|#)?\s*(is|:|=|-)?\s*\d(?:[\s.\-]*\d){3,7}\b/i,
];

/** True when a 13-19 digit string passes the Luhn check used by payment cards. */
export function passesLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * An IBAN as written ("GB82 WEST 1234 5698 7654 32"): two letters, two check
 * digits, then 11 to 30 letters or digits, spaces allowed, passing mod-97.
 */
function ibanChecksumOk(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const value = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function containsIban(text: string): boolean {
  // The candidate may run on into following words ("... 54 32 GBP"), so every
  // length from 15 to 34 characters is checksum-tested from the start.
  // Case-insensitive: parents type "gb82 west …" as often as "GB82 WEST …".
  for (const m of text.matchAll(/\b[A-Za-z]{2}\d{2}(?:[ ]?[A-Za-z0-9]){11,40}/g)) {
    const compact = m[0].replace(/ /g, "").toUpperCase();
    for (let length = 15; length <= Math.min(34, compact.length); length++) {
      if (ibanChecksumOk(compact.slice(0, length))) return true;
    }
  }
  return false;
}

/**
 * True when a run of digits contains a card number. The run may be split by
 * spaces or dashes and may carry other digits next to it, e.g. an expiry
 * ("4111 1111 1111 1111 12/28") or a reference number, so every span of whole
 * groups is checked, and a long unbroken run is checked from its start.
 */
function containsCardNumber(text: string): boolean {
  // Groups may be separated by any run of spaces (incl. non-breaking), dashes or dots.
  // Separators include line breaks: a hard-wrapped email can split a card
  // number across lines. Luhn still has to pass on the joined digits.
  const runs = text.match(/\d+(?:[\s\u00A0\u2007\u202F.\-]+\d+)*/g) ?? [];
  for (const run of runs) {
    const groups = run.split(/[^\d]+/);
    for (let i = 0; i < groups.length; i++) {
      let digits = "";
      for (let j = i; j < groups.length; j++) {
        digits += groups[j];
        if (digits.length > 19) break;
        if (digits.length >= 13 && passesLuhn(digits)) return true;
      }
      if (groups[i].length > 19) {
        for (let n = 13; n <= 19; n++) if (passesLuhn(groups[i].slice(0, n))) return true;
      }
    }
  }
  return false;
}

/** Words that mark a sentence as asking something rather than telling something. */
const QUESTION_SIGNALS =
  /\b(((a|an|one|my|our|quick|few|some|couple of|general|small|simple|follow-up)\s+)+questions?|questions?\s+(about|on|regarding|re|for|is|are)|whether|wondering|curious|inquir\w*|enquir\w*|(like|want|wanted|need|needed)\s+to\s+(know|ask|find out|check|confirm|understand))\b/i;
// "question" counts only as asking ("a quick question about...", "my question
// is..."); answering ("In response to your questions, ...") is a statement.
/**
 * "Policy" alone doesn't make a clause a question ("The camper has asthma and
 * the medication policy allows inhalers." is a disclosure). It counts only
 * inside a request for the policy: "please send / tell me / share your
 * medication policy", "what's your policy", or "your policy on/for/about X".
 */
const POLICY_REQUEST =
  /\b((send|share|explain|tell|forward|email|give|clarify|confirm|outline|describe|check)\s+((me|us)\s+)?((about|on)\s+)?(your|the|camp'?s)\s+([\w-]+\s+){0,2}polic(y|ies)|what('s|\s+is|\s+are)\s+(your|the|camp'?s)\s+([\w-]+\s+){0,2}polic(y|ies)|(your|camp'?s)\s+([\w-]+\s+){0,2}polic(y|ies)\s+(on|for|about|regarding|around|towards?))\b/i;
const INTERROGATIVE_START =
  /^\W*(hi|hello|hey|dear|thanks|also|and|but|so|just|or)?[\s,]*((regarding|about|concerning|re|on)\s+[^,?]{1,40},\s*)?(how|what|when|where|why|who|which|whom|whose|do|does|did|is|are|was|were|can|could|will|would|should|shall|may|might|if|any|has|have)\b/i;

/**
 * A clause asks rather than tells when it carries an explicit asking phrase
 * ("my question is", "I'd like to know", "whether"), or when its sentence ends
 * with "?" and the clause opens like a question, or when it is a direct
 * wh-question. An auxiliary opener alone ("Has asthma and uses an inhaler.")
 * is not enough without the "?".
 */
/**
 * A direct wh-question ("How is medication handled at camp", "What happens
 * if…") reads as a question even when the parent leaves off the "?". The
 * wh-word must be followed by an auxiliary, so a clause that uses it as a
 * conjunction ("When Sam had a seizure…", "When diagnosed with…") doesn't count.
 */
const WH_QUESTION_START =
  /^\W*(hi|hello|hey|dear|thanks|also|and|but|so|just|or)?[\s,]*((regarding|about|concerning|re|on)\s+[^,?]{1,40},\s*)?(how|what|when|where|why|which|who)\s+(is|are|was|were|do|does|did|can|could|will|would|should|shall|may|might|happens|much|many|long|often)\b/i;

/** Openers that introduce a topic rather than state a detail: "Regarding allergies, …". */
const SENTENCE_BREAK = /(?<=[.!?])\s+|(?<=[!?])(?=[A-Za-z])|(?<=[a-z]\.)(?=[A-Z])|\n+/;
const STATEMENT_VERB =
  /\b(confirmed|diagnosed|has|have|had|is|are|was|were|takes?|took|needs?|uses?|carries|gets?|got|suffers?|note|noted)\b/i;
// Words that describe one child's case, not a topic: "severe peanut allergy
// here" is a disclosure, however short.
const DISCLOSURE_WORD =
  /\b(severe|severely|mild|moderate|life[- ]threatening|anaphyla\w*|confirmed|diagnosed|chronic|known|current|recent|here|below|attached|my|our|his|her|their|mine|ours)\b/i;
const TOPIC_INTRO = /^\W*(regarding|about|concerning|re|on|as for|as to|with regard to|in terms of)\b/i;

/**
 * True when a topic is stated in an earlier comma or dash part of the clause,
 * before the asking word: "Severe peanut allergy, wondering if meals can be
 * accommodated." states the allergy and then asks, so it is a disclosure. The
 * part holding the asking word itself ("any allergy questions") still asks,
 * and a part that only introduces the topic ("Regarding allergies, I'd like to
 * know…") doesn't state anything.
 */
function topicStatedBeforeAsking(clause: string, patterns: RegExp[]): boolean {
  const signals = [QUESTION_SIGNALS.exec(clause)?.index, POLICY_REQUEST.exec(clause)?.index].filter(
    (i): i is number => i !== undefined
  );
  if (signals.length === 0) return false;
  // Split on commas and dashes, and also where "and/but/so" starts a new
  // clause ("Severe peanut allergy confirmed and I would like to know…"), so a
  // disclosure joined to the asking phrase without a comma is still found.
  const parts = clause
    .slice(0, Math.min(...signals))
    .split(/\s*(?:,|\s[-\u2013\u2014]\s)\s*|\s+(?:and|but|so)\s+(?=(?:i|i'd|i'm|we|we'd|please|can|could|would|also|just)\b)/i);
  parts.pop(); // the part the asking word belongs to
  // An introduction only exempts a part that names a general topic
  // ("Regarding allergies"), not one that states a case ("Regarding the
  // confirmed peanut allergy").
  return parts.some(
    (part) =>
      (!TOPIC_INTRO.test(part) || STATEMENT_VERB.test(part) || DISCLOSURE_WORD.test(part)) &&
      patterns.some((re) => re.test(part))
  );
}

function isQuestionLike(clause: string, sentenceAsks: boolean, patterns: RegExp[]): boolean {
  if (WH_QUESTION_START.test(clause) || (sentenceAsks && INTERROGATIVE_START.test(clause))) return true;
  if (!QUESTION_SIGNALS.test(clause) && !POLICY_REQUEST.test(clause)) return false;
  return !topicStatedBeforeAsking(clause, patterns);
}

/** True when some clause mentions the topic without asking about it. */
function hasStatementAbout(text: string, patterns: RegExp[]): boolean {
  const sentences = text
    // A sentence ends at ".", "!" or "?" followed by a space, or followed
    // straight by a letter ("stored?Allergies: peanuts"). A "." between digits
    // ("0.5 g") or before a lowercase letter ("e.g.") is not an end.
    .split(SENTENCE_BREAK)
    .map((s) => s.trim())
    .filter(Boolean);
  return sentences.some((sentence) => {
    const asks = /\?["')\]]*\s*$/.test(sentence);
    // Split on ";" and ":" so "Allergies: peanuts, medication: X; is this
    // okay?" can't pass on the strength of its last part. Commas are not split
    // on, so a list of topics in one question stays one question.
    const clauses = sentence.split(/[;:]\s*/).map((c) => c.trim()).filter(Boolean);
    return clauses.some((clause) => {
      if (!patterns.some((re) => re.test(clause))) return false;
      if (!isQuestionLike(clause, asks, patterns)) return true;
      // A sentence that doesn't end in "?" can open like a question and then
      // state something: "How is medication stored, severe peanut allergy
      // confirmed." Each later comma or dash part that mentions the topic must
      // itself read as a question.
      // This only applies to a question-shaped opener ("How is…"), not to an
      // asking phrase that covers a list ("I'm wondering whether you handle
      // allergies, medications and inhalers"), and a list item ("medication",
      // "and injuries handled at camp") is not a statement.
      const askingPhraseCovers =
        (QUESTION_SIGNALS.test(clause) || POLICY_REQUEST.test(clause)) && !topicStatedBeforeAsking(clause, patterns);
      // This holds whether or not the sentence ends in "?": "How is medication
      // stored, severe peanut allergy confirmed?" still states the allergy.
      // An asking phrase covers a following list ("I'm wondering whether you
      // handle allergies, medications and inhalers") but not a stated detail
      // after it ("Please share your medication policy, severe peanut allergy
      // confirmed"), so later parts are still checked.
      // Also split before every "and/but/so", keeping the word on the part,
      // so a disclosure joined by "and" ("Please share your medication policy
      // and severe peanut allergy confirmed") is checked on its own. A topic
      // list still passes: "medications" / "and inhalers" are bare list items.
      // A comma splits even with no space after it ("policy,severe peanut
      // allergy confirmed"), except between digits ("1,000"). Brackets split
      // too, so "Please share your medication policy (severe peanut allergy
      // confirmed)" checks the bracketed statement on its own. A reason
      // ("because/since severe peanut allergy was confirmed") is its own part.
      const allParts = clause.split(
        /,\s+|,(?=[^\s\d])|\s*[()[\]]\s*|\s+[–—-]\s+|\s+(?=(?:and|but|so|because|since|given that|now that|due to|owing to|thanks to|as a result of|in light of|considering)\s)/i
      );
      // A list item is a bare topic: one or two words, or (under an asking
      // phrase) up to four words that actually read as a list ("medications
      // and inhalers"), with no statement verb and no disclosure word.
      const isListItem = (part: string) => {
        if (STATEMENT_VERB.test(part) || DISCLOSURE_WORD.test(part)) return false;
        const words = part.split(/\s+/).length;
        if (words <= 2) return true;
        return askingPhraseCovers && words <= 4 && /\b(and|or|plus)\b/i.test(part);
      };
      // The request-bearing first part can carry a case too, whatever word
      // joins it ("Please share your medication policy for a confirmed peanut
      // allergy"): a confirmed or diagnosed detail next to the topic is a
      // disclosure. ("their EpiPen" in a question about campers is not.)
      const CASE_MARKER = /\b(confirmed|diagnosed)\b/i;
      const first = allParts[0] ?? "";
      // A question about how such cases are handled ("How do you handle
      // campers with a confirmed peanut allergy?") describes, not discloses.
      // The first part itself must be the question: an introduction before it
      // ("Regarding the confirmed peanut allergy, how is medication stored?")
      // states the case on its own.
      const questionShaped = asks && (WH_QUESTION_START.test(first) || INTERROGATIVE_START.test(first));
      if (!questionShaped && CASE_MARKER.test(first) && patterns.some((re) => re.test(first))) return true;
      return allParts.slice(1).some((part, i) => {
        if (!patterns.some((re) => re.test(part)) || isQuestionLike(part, false, patterns)) return false;
        if (isListItem(part)) return false;
        // "and/or …" ends a list only when the part before it was a list item
        // ("allergies, medication, and injuries handled at camp"). After a
        // full clause ("How is medication stored, and please note the
        // confirmed peanut allergy") it starts a new statement.
        // The "and/or" part must itself be bare: "allergies, and severe peanut
        // allergy confirmed" ends with a disclosure, not a list item.
        // In a question that opens with a question word and ends in "?" ("How
        // are allergies and injuries handled at camp?"), a bare "and/or" part
        // is a second topic of the same question.
        if (
          /^(and|or)\b/i.test(part) &&
          asks &&
          WH_QUESTION_START.test(clause) &&
          !STATEMENT_VERB.test(part) &&
          !DISCLOSURE_WORD.test(part)
        ) {
          return false;
        }
        if (
          /^(and|or|plus|as well as|also)\b/i.test(part) &&
          isListItem(allParts[i]) &&
          !STATEMENT_VERB.test(part) &&
          !DISCLOSURE_WORD.test(part)
        ) {
          return false;
        }
        return true;
      });
    });
  });
}

/**
 * True when an email that names a banking detail (account, transit, CVV…) also
 * carries a run of 3 or more digits anywhere, so "Is my CVV 123 needed?" and
 * "What's the transit number? Mine is 00123." stay tier 1. Dollar amounts and
 * years ("$250", "2027") don't count. Any other number errs on the safe side.
 */
/**
 * Digits written in short groups right after a banking label ("account number
 * 12 34 56 78", "CVV 1 2 3", "transit 0-0-1-2-3") are one supplied value.
 */
const LABEL_THEN_DIGIT_GROUPS = new RegExp(
  `\\b(${SECURITY_CODE_LABELS}|sort\\s*code|code|pin|account|acct|transit|institution|routing|iban|card|number|no\\.?|#)\\s*(number|no\\.?|#)?\\s*(is|=|:|-)?\\s*((?:\\d[\\s.\\-]*){3,})`,
  "gi"
);

function bankingNumberSupplied(text: string): boolean {
  for (const match of text.matchAll(LABEL_THEN_DIGIT_GROUPS)) {
    // Any 3+ digits right after a label, even year-shaped ones, are the value.
    if (match[4].replace(/\D/g, "").length >= 3) return true;
  }
  for (const match of text.matchAll(/(?<![$\d,.])\d{3,}(?![\d.,]*\s*\$)/g)) {
    const run = match[0];
    if (!/^(19|20)\d{2}$/.test(run)) return true;
    // A year-shaped number right after a code label is the code itself
    // ("security code 2027", "PIN: 1999"), not a year.
    const before = text.slice(Math.max(0, (match.index ?? 0) - 30), match.index);
    if (CODE_LABEL_BEFORE.test(before)) return true;
  }
  return false;
}

const CODE_LABEL_BEFORE = new RegExp(
  `\\b(${SECURITY_CODE_LABELS}|code|pin|account|acct|transit|institution|routing|card|number|no\\.?|#)\\s*(is|=|:|-)?\\s*$`,
  "i"
);

/**
 * Quantities as parents write them: digits, fractions ("1/2", "½") and number
 * words up to twenty. A lookbehind instead of \b, so "½" (not a word
 * character) still starts a match.
 */
const QTY =
  "(?<![\\w/.])(?:\\d+(?:\\.\\d+)?|\\d+\\/\\d+|[½¼¾]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|half an?|half|a quarter of an?|a quarter|quarter)";

/** A dose ("10mg", "2 puffs") is always someone's own medical detail. */
/**
 * Words that describe a medicine's form and may sit between the count and the
 * unit: "one extended-release tablet", "two chewable pills", "a 24-hour patch".
 */
const DOSE_FORM =
  "(?:(?:extended|slow|controlled|delayed|immediate|sustained|timed|modified)[- ]release\\s+|(?:chewable|dissolvable|dispersible|orally disintegrating|disintegrating|sublingual|effervescent|enteric[- ]coated|film[- ]coated|coated|scored|gel|liquid|soft|hard|generic|prescription|crushed|half|whole|small|large|low[- ]dose|xr|er|sr|cr|dr|la|odt|\\d+[- ]?(?:hour|hr|mg))\\s+){0,2}";
const DOSAGE_PATTERN = new RegExp(
  `(?:${QTY}|\\ba|\\ban)(?:\\s|-)?${DOSE_FORM}(?:mg|mcg|µg|milligrams?|micrograms?|iu|puffs?|pills?|capsules?|drops?|lozenges?|suppositor(?:y|ies))\\b`,
  "i"
);
/**
 * "Tablet" is also a device ("Can my child bring one tablet to camp?"). A
 * tablet count is a dose unless the email is plainly about devices and has no
 * medical or dose context. "Two tablets of Advil" and "takes one tablet" stay
 * doses; unknown cases stay tier 1.
 */
const TABLET_COUNT = new RegExp(`(?:${QTY}|\\ba|\\ban)\\s?${DOSE_FORM}tablets?\\b`, "i");
const TABLET_AS_DOSE =
  /\b(tak(e|es|ing|en)|took|give|gives|given|giving|swallow\w*|needs?|needed|prescribed)\s+(\w+\s+){0,2}tablets?\b|\btablets?\s*(\(|of\b|at\b|twice\b|once\b|every\b|with\b|before\b|after\b|each\b|tonight\b|in the morning\b|containing\b|contains\b|for (bed|bedtime|the night|night|his|her|their)\b|at night\b|daily\b)/i;
const DEVICE_CONTEXT =
  /\b(ipads?|kindles?|e-?readers?|devices?|electronics?|screens?|phones?|smart ?phones?|laptops?|chargers?|games?|gaming|wi-?fi|movies?|apps?|screen time|tech|bring|bringing|pack|packing|charg\w*|play\w*|watch\w*|read\w*)\b/i;
/**
 * A volume ("5 ml", "10cc") counts as a dose unless that volume itself names a
 * container or toiletry ("500ml water bottle", "100 ml sunscreen"), and the
 * email has no medical context. The container word must follow the volume, so
 * an unrelated "water bottle" elsewhere can't exempt "5ml amoxicillin".
 * Unknown cases stay tier 1, since drug names can't be listed.
 */
const VOLUME_PATTERN = new RegExp(`(?:${QTY}|\\ba|\\ban)(?:\\s|-)?(?:ml|cc|millilit(?:er|re)s?)\\b`, "gi");
const DOSE_CONTEXT = /\b(dose|doses|dosage|syrup|liquid medicine|twice a day|once a day|daily|every \d+ hours)\b/i;
const CONTAINER_CONTENTS_OK =
  /^(water|juice|milk|lemonade|tea|coffee|ice|electrolytes?|gatorade|sports|soda|pop|smoothie|soup|snacks?|sunscreen|sunblock|shampoo|conditioner|soap|lotion|repellent|bug|insect)$/i;
const CONTAINER_AFTER_VOLUME =
  /^\s*((water|reusable|refillable|insulated|plastic|metal|steel|stainless|travel|sports?|squeeze|drink|drinking|spf\s*\d+)\s+)?(bottles?|sunscreen|sunblock|shampoo|conditioner|soap|lotion|bug spray|insect repellent|toiletr(y|ies)|containers?|thermos|flask|cup|jug|tube|can)\b/i;
// Only the words right after the volume count, with at most one describing
// word ("500ml water bottle"); "5 ml amoxicillin with water" is not a container.

/** "Two units" is a dose only next to medical context ("4 units of insulin"). */
/**
 * "takes 4 units of somatropin", "inject 2 units": units given to a person.
 * "reserve two units for family camp" or "two units of the lodge" are not.
 */
function unitAdministered(text: string): boolean {
  const unitRe = new RegExp(UNIT_COUNT.source, "gi");
  for (const m of text.matchAll(unitRe)) {
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 30), start);
    const after = text.slice(start + m[0].length, start + m[0].length + 40);
    if (/\b(takes?|taking|took|give|gives|given|giving|inject\w*|administer\w*|needs?|needed|dose of|on)\s+(\w+\s+){0,2}$/i.test(before)) {
      return true;
    }
    if (/^\s*of\s+\S/i.test(after) && !/^\s*of\s+(the\s+|our\s+|a\s+)?(cabins?|lodges?|rooms?|housing|accommodation|camp|site|townhouses?|apartments?|condos?|duplex)\b/i.test(after)) {
      return true;
    }
  }
  return false;
}

const UNIT_COUNT = new RegExp(`${QTY}(?:\\s|-)?units?\\b`, "i");

/**
 * Grams are a dose when given to someone ("takes 0.5 g of levetiracetam",
 * "0.5 g each evening") or next to medical context, not in a packing list
 * ("100 grams of trail mix").
 */
const GRAM_COUNT = new RegExp(`${QTY}(?:\\s|-)?(?:g|gm|grams?)\\b`, "gi");
function gramDose(text: string): boolean {
  for (const m of text.matchAll(GRAM_COUNT)) {
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 30), start);
    const after = text.slice(start + m[0].length, start + m[0].length + 50);
    if (/\b(takes?|taking|took|give|gives|given|giving|inject\w*|administer\w*|dose of|on)\s+(\w+\s+){0,2}$/i.test(before)) {
      return true;
    }
    if (/^\s*(of\s+\S+\s+)?(each|every|per|a|at|twice|once|three times)\s+(day|days|morning|evening|night|bedtime|dose|meal|meals|hours?|daily)\b/i.test(after)) {
      return true;
    }
    if (/^\s*(daily|nightly|twice|once)\b/i.test(after)) return true;
  }
  return false;
}

/** "pack/bring/need … a teaspoon" or "a teaspoon for meals/eating": cutlery. */
const UTENSIL_BEFORE = /\b(pack|packing|bring|bringing|buy|borrow|lend|forgot|lost)\s+(\w+\s+){0,2}$/i;
const UTENSIL_AFTER = /^\s*(for|to)\s+(meals?|eating|lunch|breakfast|dinner|snacks?|camp|cooking|baking|the kitchen|the bake sale)\b/i;
/** "two tablespoons of sugar": a food measure. */
const FOOD_AFTER =
  /^\s*of\s+(\w+\s+)?(sugar|salt|flour|butter|oil|vanilla|cinnamon|cocoa|baking soda|baking powder|jam|honey|peanut butter|milk|water|coffee|tea)\b/i;

/** Spoon measures ("1 tsp", "half a teaspoon", "2 tbsp") are liquid-medicine doses. */
const SPOON_DOSE = new RegExp(
  `(?:${QTY}|\\ba|\\ban)(?:\\s|-)*(?:tsp|tsps|teaspoons?|teaspoonfuls?|tbsp|tbsps|tablespoons?)\\b`,
  "i"
);

/**
 * Sprays and patches are doses ("2 sprays of nasal spray", "a nicotine patch")
 * unless their sentence is plainly about something else (bug spray,
 * sunscreen, tent or clothing repair) and the email has no medical context.
 */
// Up to two describing words may sit between the count and the unit ("two
// transdermal patches", "a nicotine patch"); a non-medical describing word
// ("a bug spray", "two iron-on patches") is judged like "of bug spray".
const SPRAY_OR_PATCH = new RegExp(
  `(?:${QTY}|\\ba|\\ban)(?:\\s|-)?((?:[a-z][\\w-]*\\s+){0,2}?)(?:sprays?|patch(?:es)?)\\b`,
  "i"
);
const NON_MEDICAL_SPRAY_PATCH_WORD =
  /\b(bug|insect|mosquito|tick|repellent|deet|sunscreen|sunblock|deodorant|hair|body|cooking|paint|pepper|bear|water|garden|repair|tire|tyre|bike|iron-on|sew-on|embroidered|merit|badge|camp|cloth|fabric|denim|leather|velcro|pumpkin|strawberry|berry|cabbage|vegetable|grass|mud|sunny|shady)\b/i;
const NON_MEDICAL_SPRAY_PATCH_AFTER =
  /^\s*(?:(?:of\s+(?:the\s+|their\s+|his\s+|her\s+)?(?:bug|insect|mosquito|tick|repellent|deet|sunscreen|sunblock|deodorant|hair|body|cooking|paint))|(?:for|to)\s+(?:\w+\s+){0,2}(?:repair\w*|fix\w*|mend\w*|tents?|tarps?|bikes?|tires?|tyres?|tubes?|jackets?|clothes|clothing|badges?|sewing|uniforms?))\b/i;

function containsDose(text: string): boolean {
  if (SPRAY_OR_PATCH.test(text)) {
    const medicalContext = DOSE_CONTEXT.test(text) || MEDICAL_PATTERNS.some((re) => re.test(text));
    if (medicalContext) return true;
    // Judged per spray/patch from the words right after it: what is counted
    // ("of bug spray", "of sunscreen") or what it is for ("for repairing the
    // tent"). A non-medical word elsewhere ("before applying sunscreen", "on
    // his knee") doesn't exempt "two sprays of mometasone".
    const re = new RegExp(SPRAY_OR_PATCH.source, "gi");
    for (const m of text.matchAll(re)) {
      const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 50);
      if (NON_MEDICAL_SPRAY_PATCH_WORD.test(m[1] ?? "")) continue;
      if (!NON_MEDICAL_SPRAY_PATCH_AFTER.test(after)) return true;
    }
  }
  if (DOSAGE_PATTERN.test(text)) return true;
  if (SPOON_DOSE.test(text)) {
    // A spoon is a dose unless its sentence is about food or cutlery and the
    // email has no medical context ("pack a teaspoon for meals", "two
    // tablespoons of sugar for the bake sale").
    const medical = DOSE_CONTEXT.test(text) || MEDICAL_PATTERNS.some((re) => re.test(text));
    if (medical) return true;
    // Judged per spoon: it is food or cutlery only when the words right around
    // it say so ("pack a teaspoon", "a teaspoon for meals", "two tablespoons of
    // sugar"). "1 tsp of amoxicillin with meals" names something else after
    // "of", so it stays a dose.
    const spoonRe = new RegExp(SPOON_DOSE.source, "gi");
    for (const m of text.matchAll(spoonRe)) {
      const start = m.index ?? 0;
      const before = text.slice(Math.max(0, start - 30), start);
      const after = text.slice(start + m[0].length, start + m[0].length + 40);
      const utensil = UTENSIL_BEFORE.test(before) || UTENSIL_AFTER.test(after);
      const food = FOOD_AFTER.test(after);
      // "a teaspoon of amoxicillin" names what is measured; unless that is a
      // food, it is a dose whatever comes before it.
      const measuresSomething = /^\s*of\s+\S/i.test(after);
      if (measuresSomething && !food) return true;
      if (!utensil && !food) return true;
    }
  }
  if (gramDose(text)) return true;
  if (new RegExp(GRAM_COUNT.source, "i").test(text) && (DOSE_CONTEXT.test(text) || MEDICAL_PATTERNS.some((re) => re.test(text)))) {
    return true;
  }
  if (UNIT_COUNT.test(text) && (DOSE_CONTEXT.test(text) || MEDICAL_PATTERNS.some((re) => re.test(text)) || unitAdministered(text))) {
    return true;
  }
  if (TABLET_COUNT.test(text)) {
    const medical = DOSE_CONTEXT.test(text) || MEDICAL_PATTERNS.some((re) => re.test(text));
    if (medical || TABLET_AS_DOSE.test(text)) return true;
    // The device exemption is judged per sentence that mentions a tablet, so
    // an unrelated "Should he bring a water bottle?" can't exempt "My son needs
    // one tablet (amoxicillin) tonight."
    const sentences = text.split(SENTENCE_BREAK);
    const tabletSentences = sentences.filter((sentence) => TABLET_COUNT.test(sentence));
    if (tabletSentences.some((sentence) => !DEVICE_CONTEXT.test(sentence))) return true;
  }
  // A volume is a container ("500 ml water bottle") only when a container word
  // follows it and its own sentence has no medical or dose context, so an
  // unrelated "How is medication stored?" can't turn a water bottle into a dose.
  const sentenceRe = /[^.!?\n]+[.!?]*/g;
  for (const sentence of text.match(sentenceRe) ?? []) {
    const volumes = [...sentence.matchAll(VOLUME_PATTERN)];
    if (volumes.length === 0) continue;
    if (DOSE_CONTEXT.test(sentence) || MEDICAL_PATTERNS.some((re) => re.test(sentence))) return true;
    // The container is only exempt when it doesn't hold something unnamed
    // as food or drink: "a 100 ml bottle containing levetiracetam" is a dose.
    for (const m of volumes) {
      const after = sentence.slice((m.index ?? 0) + m[0].length);
      const container = CONTAINER_AFTER_VOLUME.exec(after);
      if (!container) return true;
      const rest = after.slice(container.index + container[0].length);
      const holds = /^\s*(?:containing|contains|filled with|full of|of|with)\s+(?:the\s+|his\s+|her\s+|their\s+|some\s+)?([\w-]+)/i.exec(rest);
      if (holds && !CONTAINER_CONTENTS_OK.test(holds[1])) return true;
    }
  }
  return false;
}

const TOPIC_WORDS =
  /\b(policy|policies|question|questions|query|inquiry|enquiry|storage|form|forms|info|information|procedure|procedures|rules|guidelines|handling|process|plan|plans|update)\b/i;

/**
 * A subject that only names a topic ("Medication storage", "Allergy policy
 * question"): at most four words, no ":" or ";" carrying a value, and a topic
 * word. Anything else in the subject is checked like the body.
 */
function isTopicLabel(subject: string): boolean {
  const trimmed = subject.trim().replace(/^(re|fwd?):\s*/i, "");
  if (/[:;]/.test(trimmed)) return false;
  // A label names a topic; words that state or own something make it a
  // disclosure ("Confirmed peanut allergy update", "My son's EpiPen").
  if (/\b(confirmed|diagnosed|severe|has|have|had|is|are|was|my|our|his|her|their)\b/i.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length <= 4 && TOPIC_WORDS.test(trimmed);
}

/** Scan an email's parts. Body-like parts can be any number of strings. */
/**
 * "My bank account is 12345678", "refund to my bank account 12 34 56 78": a
 * bank account named with a supplied number, even without the word "number".
 * Just mentioning a bank account ("I'll pay from my bank account") is not.
 */
function bankAccountSupplied(text: string): boolean {
  return /\b(bank|chequing|checking|savings|deposit)\s+account\s*(is|=|:|-)?\s*(?:\d[\s.\-]*){3,}/i.test(text);
}

export function scanForSensitiveContent(...parts: (string | null | undefined)[]): SensitiveScan {
  return scanEmail({ body: parts.filter(Boolean).join("\n") });
}

/**
 * Scan an email. A subject that only names a topic ("Medication storage")
 * isn't read as a disclosure; any other subject is checked like the body.
 */
export function scanEmail(input: {
  subject?: string | null;
  body?: string | null;
  instructions?: string | null;
}): SensitiveScan {
  const subject = input.subject ? normalizeQuotes(input.subject) : null;
  const statementText = normalizeQuotes(
    [subject && !isTopicLabel(subject) ? subject : null, input.body, input.instructions]
      .filter(Boolean)
      .join("\n")
  );
  const text = normalizeQuotes([input.subject, input.body, input.instructions].filter(Boolean).join("\n"));
  const personal = isPersonal(text);
  const kinds: SensitiveKind[] = [];
  const policyTopics: SensitiveKind[] = [];
  const add = (kind: SensitiveKind, tierOne: boolean) => (tierOne ? kinds : policyTopics).push(kind);

  // A medical or incident mention is only a policy question (tier 2) when every
  // clause that mentions it reads as a question. A statement such as
  // "Allergies: peanuts. Medication: cetirizine 10mg daily." is someone's own
  // details, whoever it is about, even if a question follows it.
  if (containsDose(text)) add("medical", true);
  else if (MEDICAL_PATTERNS.some((re) => re.test(text))) {
    add("medical", personal || hasStatementAbout(statementText, MEDICAL_PATTERNS));
  }
  // Card and bank numbers are someone's own details by definition. Banking
  // words alone ("What is the camp's bank account number for the deposit?",
  // "Do you store the card number?") are a payment-procedure question: tier 1
  // only when a clause states them or a number comes with them.
  if (containsCardNumber(text) || containsIban(text) || bankAccountSupplied(text)) add("payment", true);
  else if (BANKING_PATTERNS.some((re) => re.test(text))) {
    add("payment", hasStatementAbout(statementText, BANKING_PATTERNS) || bankingNumberSupplied(text));
  }
  if (ALWAYS_PERSONAL_INCIDENT_PATTERNS.some((re) => re.test(text))) add("incident", true);
  else if (INCIDENT_PATTERNS.some((re) => re.test(text))) {
    add("incident", personal || hasStatementAbout(statementText, INCIDENT_PATTERNS));
  }

  // Telling us about money troubles is tier 1; asking how fee help works is not.
  // Last on purpose: when an email also has medical details, those pick its category.
  const hardshipPatterns = hardshipPatternsFor(text);
  const hardship = hardshipPatterns.some((re) => re.test(text));
  const proof = INCOME_PROOF_PATTERNS.some((re) => re.test(text));
  if (INCOME_AMOUNT.test(text) || (FAMILY_CHANGE.test(text) && MONEY_WORDS.test(text))) add("hardship", true);
  else if (hardship || proof) {
    add(
      "hardship",
      (hardship && (personal || hasStatementAbout(statementText, hardshipPatterns))) ||
        (proof && hasStatementAbout(statementText, INCOME_PROOF_PATTERNS))
    );
  }

  return { sensitive: kinds.length > 0, kinds, policyTopics };
}

const KIND_TO_CATEGORY: Record<SensitiveKind, EmailCategory> = {
  medical: "medical",
  payment: "billing",
  incident: "behavior",
  hardship: "billing",
};

const KIND_WORDS: Record<SensitiveKind, string> = {
  medical: "medical",
  payment: "payment",
  incident: "incident or discipline",
  hardship: "financial",
};

/** Category for a sensitive email: the first kind found wins. */
export function categoryForSensitive(kinds: SensitiveKind[]): EmailCategory {
  return kinds.length > 0 ? KIND_TO_CATEGORY[kinds[0]] : "other";
}

export function sensitiveSummary(kinds: SensitiveKind[]): string {
  const words = kinds.map((k) => KIND_WORDS[k]).join(", ");
  return `${SENSITIVE_LABEL} (contains ${words} details). Not sent to the AI.`;
}

/**
 * A fixed holding note the director can edit. It is written by code, not the
 * model, and repeats nothing from the parent's email.
 */
export function holdingDraft(contacts: string[] = []): string {
  return [
    "Hello,",
    "Thank you for your message. The camp director has received it and will follow up with you personally.",
    contacts.length > 0 ? `You can also reach the right person directly:\n${contacts.join("\n")}` : null,
    "The Camp Office",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const SENSITIVE_HOLDING_DRAFT = holdingDraft();
