// An opt-in sample of parent emails with the families taken out, which a
// director checks and downloads. Nothing here sends or stores anything.
//
// It hides too much on purpose: any capitalised word that isn't on the lists
// below is treated as a name. A hidden street or team name costs nothing; a
// child's name left in does.

import { scanEmail } from "@/lib/ai/sensitive";
import type { SampleEmail } from "@/lib/sample-file";

/** Only the start of a very long email is used. */
const MAX_CHARS = 10_000;

export interface SampleSource {
  id: string;
  original_email: string;
  subject: string | null;
  sender_name: string | null;
  sender_email: string | null;
  sensitive_kinds: string[] | null;
  body_removed_at: string | null;
}

const words = (list: string) => new Set(list.trim().split(/\s+/));

/** Capitalised wherever they appear, and never a person. */
const ALWAYS_FINE = words(`
  i i'm i'd i'll i've monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays
  thursdays fridays saturdays sundays january february march april june july august september october
  november december christmas easter thanksgiving halloween english french canada canadian ontario
  pm am ok faq pdf tv gps rsvp asap eta diy sms usb id re fwd fw cc ps`);

/** Fine at the start of a sentence, where every word has a capital. */
const SENTENCE_STARTERS = words(`
  a about above according actually additionally after again ages all almost along already also although always an and another any anyone
  anything apologies are aren't around arrival as ask at attached back be because been before being below besides best between
  both bus but by call camp camper campers can can't cancel cheers child children confirming congratulations could couldn't
  currently date dates day days dear definitely departure deposit did didn't do does doesn't don't due during each early
  either email enjoy even ever every everyone everything evening excited finally first five follow following for forgot
  forms four from further general get getting give given giving glad go going good got great group had happy has hasn't have
  haven't having he he'd he'll he's hello help her here here's hers hey hi him his hope hoping how however if in information
  instead is isn't it it's its just keep kids kind kindly last late lastly later leadership let let's like long look looking lots love lunch
  make many may maybe me meals meanwhile might mine money more morning most mum mom dad much must my name need never new next night
  no none nor not nothing now of off office on once one only or other otherwise our ours out over overnight packing parent parents
  payment perhaps phone pick pickup please possible previously question questions quick quickly rather received recently refund regarding
  regards registration rental request respectfully right same saw second see seems send sent session several she she'd she'll she's
  should shouldn't since sincerely so some someone something sometimes soon sorry spring start still subject summer sure swim
  take talk tell thank thanks that that's the their them then there there's these they they'd they'll they're they've third
  this those though three through time to today tomorrow tonight too transportation two under unfortunately until up update
  urgent us usually very wait waiting want wanted was wasn't we we'd we'll we're we've week weekend weeks welcome well were
  what what's when where where's whether which while who who's whose why will winter with without won't wondering work would
  wouldn't yes yesterday yet you you'd you'll you're you've your yours youth warm warmly warmest`);

const WORD = /[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*/gu;
const STREET =
  "street|st|avenue|ave|road|rd|drive|dr|lane|ln|crescent|cres|court|crt|ct|boulevard|blvd|way|place|pl|trail|terrace|circle|cir|highway|hwy|line|concession|parkway|pkwy|close|gate|grove|heights|hill|square|sq|row|path";

const isCapitalised = (word: string) => /^\p{Lu}/u.test(word);

/** The separate words of people's names, for finding them however they're typed. */
function nameWords(names: (string | null | undefined)[]): Set<string> {
  const found = new Set<string>();
  for (const name of names) {
    for (const [word] of (name ?? "").replace(/[’‘]/g, "'").matchAll(WORD)) {
      if (word.length >= 2) found.add(word.toLowerCase());
    }
  }
  return found;
}

/** Contact details and numbers, which have a shape of their own. */
function hideDetails(text: string): string {
  return text
    .replace(/[^\s<>()[\],;:"]+@[^\s<>()[\],;:"]+/g, "[EMAIL]")
    .replace(/\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi, "[LINK]")
    .replace(/\b[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){0,4}\.(?:com|ca|org|net|edu|church|camp|info|co)\b(?:\/[^\s<>"')]*)?/gi, "[LINK]")
    .replace(/(^|\s)@[\w.]{2,}/g, "$1[NAME]")
    // "Unit 4, 12 Maple Grove Road, Barrie" up to the end of the street.
    .replace(
      new RegExp(`(?:\\b(?:unit|apt|apartment|suite)\\.?\\s*#?\\w+\\s*,?\\s*)?\\b\\d+[a-z]?(?:-\\d+)?[ \\t]+(?:[\\p{L}\\d'.-]+[ \\t]+){1,4}?(?:${STREET})\\b\\.?(?:[ \\t]+(?:north|south|east|west|[nsew])\\b)?`, "giu"),
      (match) => (/^\d+\s*(?:am|pm|kids?|campers?|people|of|to|and|or)\b/i.test(match) ? match : "[ADDRESS]")
    )
    .replace(/\b(?:p\.?\s?o\.?\s*box|r\.?r\.?\s*#?)\s*\d+/gi, "[ADDRESS]")
    .replace(/\b[a-z]\d[a-z][ -]?\d[a-z]\d\b/gi, "[ADDRESS]")
    // Phone numbers, then any other long run of digits (member and health numbers).
    .replace(/(?:\+?\d{1,3}[ .-]?)?\(?\b\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b(?:\s*(?:x|ext\.?)\s*\d+)?/gi, "[PHONE]")
    .replace(/\b\d{3}[ .-]\d{4}\b/g, "[PHONE]")
    // Only birthdays: the dates of a stay are what the email is about.
    .replace(/\b(born(?:\s+on)?|birthday(?:\s+is)?|birth\s?date|date of birth|dob)\b[\s:]*[^\n.;]{4,30}?\b(?:19|20)\d\d\b/gi, "$1 [DATE]")
    .replace(/\b\d{5,}\b/g, "[NUMBER]");
}

/** One email's text with the people taken out. */
export function anonymise(text: string, known: Set<string>): string {
  const clean = hideDetails(text.slice(0, MAX_CHARS).replace(/[’‘]/g, "'"));

  // "my son maya": a name typed without its capital, said to be one.
  const named = new Set(known);
  for (const [, name] of clean.matchAll(
    /\b(?:named|called|name is|name's|(?:my|our) (?:son|daughter|child|kid|husband|wife|partner|grandson|granddaughter|niece|nephew))[ ,]+([\p{L}'-]{2,})/giu
  )) {
    const word = name.toLowerCase();
    if (!SENTENCE_STARTERS.has(word) && !ALWAYS_FINE.has(word)) named.add(word);
  }

  const hidden = clean.replace(WORD, (word, at: number) => {
    // Our own placeholders.
    if (clean[at - 1] === "[" && clean[at + word.length] === "]") return word;
    const lower = word.toLowerCase();
    const base = lower.replace(/'s$/, "");
    const ending = /'s$/i.test(word) ? "'s" : "";
    const before = clean.slice(Math.max(0, at - 20), at);
    const starts = /(?:^|[.!?:\n]|[-*•>])["'( \t]*$/.test(before);
    if (named.has(lower) || named.has(base)) {
      // A family called "Will" or "Hope" also uses those as ordinary words.
      const ordinary = SENTENCE_STARTERS.has(base) || ALWAYS_FINE.has(base);
      if (!ordinary || isCapitalised(word)) return "[NAME]" + ending;
    }
    if (!isCapitalised(word) || ALWAYS_FINE.has(lower)) return word;
    if (lower === "may" && /^\s+\d/.test(clean.slice(at + word.length))) return word;
    if (starts && SENTENCE_STARTERS.has(lower)) return word;
    // SHOUTED ordinary words.
    if (word.length > 1 && word === word.toUpperCase() && SENTENCE_STARTERS.has(lower)) return word;
    return "[NAME]" + ending;
  });
  // "Priya van der Berg" reads as one person, and doesn't give away the shape of the name.
  return hidden.replace(/\[NAME\](?:[ \t]+(?:(?:van|von|der|den|de|la|le|du|da|di|del|bin|al)[ \t]+)*\[NAME\])+/g, "[NAME]").trim();
}

/** The emails that may be shared, cleaned. Private ones are left out entirely. */
export function buildSample(emails: SampleSource[], peopleNames: (string | null | undefined)[]): SampleEmail[] {
  const people = nameWords(peopleNames);
  return emails
    .filter(
      (e) =>
        !e.body_removed_at &&
        !e.sensitive_kinds?.length &&
        e.original_email.trim() &&
        // Checked again here, because an email saved long ago may never have been.
        !scanEmail({ subject: e.subject, body: e.original_email }).sensitive
    )
    .map((e) => {
      const known = new Set([...people, ...nameWords([e.sender_name, e.sender_email?.split("@")[0].replace(/[\d._+-]+/g, " ")])]);
      return { id: e.id, subject: anonymise(e.subject ?? "", known), body: anonymise(e.original_email, known) };
    });
}
