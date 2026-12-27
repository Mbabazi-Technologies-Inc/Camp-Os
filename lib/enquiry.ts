// Group enquiries: "can our youth group book a weekend?" read out of an email,
// so the reply and the booking can be made together.

/** What an email says about a group stay. Anything it doesn't say is null. */
export interface GroupEnquiry {
  group_name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
  headcount: number | null;
}

export interface BookingDates {
  id: string;
  name: string;
  arrival_date: string | null;
  departure_date: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a date that exists: "2027-02-30" does not. */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Keeps only values that make sense, whoever wrote them (the AI or a form). */
export function cleanEnquiry(raw: unknown): GroupEnquiry | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const name = typeof value.group_name === "string" ? value.group_name.trim().slice(0, 120) : "";
  const arrival = isRealDate(value.arrival_date) ? value.arrival_date : null;
  const departure = isRealDate(value.departure_date) ? value.departure_date : null;
  const people = Number(value.headcount);
  return {
    group_name: name || null,
    arrival_date: arrival,
    departure_date: arrival && departure && departure >= arrival ? departure : null,
    headcount: Number.isInteger(people) && people > 0 && people < 10_000 ? people : null,
  };
}

/** Bookings that share a night with these dates. Leaving the day another group arrives is fine. */
export function bookingsDuring<T extends BookingDates>(
  bookings: T[],
  arrival: string | null,
  departure: string | null
): T[] {
  if (!arrival) return [];
  const end = departure && departure > arrival ? departure : arrival;
  return bookings.filter((b) => {
    if (!b.arrival_date) return false;
    const bEnd = b.departure_date && b.departure_date > b.arrival_date ? b.departure_date : b.arrival_date;
    // A one-day visit has no night, so it clashes with any stay covering that day.
    if (arrival === end || b.arrival_date === bEnd) return b.arrival_date <= end && bEnd >= arrival;
    return b.arrival_date < end && bEnd > arrival;
  });
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const MONTH = `(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")}|sept)\\.?`;
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const WEEKDAY = "(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s+)?";

const monthNumber = (word: string) => MONTHS.findIndex((m) => m.startsWith(word.toLowerCase().slice(0, 3))) + 1;

/** The next time this month and day comes round, on or after today. */
function nextDate(month: number, day: number, today: string): string | null {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    const iso = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (isRealDate(iso) && iso >= today) return iso;
  }
  return null;
}

const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** "March 12 to 14", "Friday, March 12 - Sunday, March 14", "the weekend of March 13". */
function findDates(text: string, today: string): { arrival: string | null; departure: string | null } {
  const range = new RegExp(
    `${WEEKDAY}\\b${MONTH}\\s+${DAY}\\s*(?:to|until|through|and|-|\\u2013)\\s*${WEEKDAY}(?:${MONTH}\\s+)?${DAY}\\b`,
    "i"
  ).exec(text);
  if (range) {
    const arrival = nextDate(monthNumber(range[1]), Number(range[2]), today);
    const departure = arrival
      ? nextDate(range[3] ? monthNumber(range[3]) : monthNumber(range[1]), Number(range[4]), arrival)
      : null;
    // "to 14" after "March 12" is days away, not next year.
    const sensible = arrival && departure && departure <= addDays(arrival, 31);
    return { arrival, departure: sensible ? departure : null };
  }
  const weekend = new RegExp(`weekend\\s+(?:of|starting)\\s+(?:the\\s+)?${WEEKDAY}${MONTH}\\s+${DAY}\\b`, "i").exec(text);
  if (weekend) {
    const date = nextDate(monthNumber(weekend[1]), Number(weekend[2]), today);
    if (!date) return { arrival: null, departure: null };
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    // The Friday that starts the weekend this date falls in.
    const friday = addDays(date, day === 6 ? -1 : day === 0 ? -2 : (5 - day + 7) % 7);
    return friday >= today ? { arrival: friday, departure: addDays(friday, 2) } : { arrival: null, departure: null };
  }
  return { arrival: null, departure: null };
}

function findHeadcount(text: string): number | null {
  const match =
    /\b(\d{1,3})\s+(?:people|guests|of us|kids|students|youth|teens|adults|participants|campers|women|men|leaders)\b/i.exec(text) ??
    /\bgroup of\s+(?:about|around|roughly|up to)?\s*(\d{1,3})\b/i.exec(text);
  return match ? Number(match[1]) : null;
}

function findGroupName(text: string, senderName?: string | null): string | null {
  const named =
    /\b((?:[A-Z][\w'.-]*\s+){1,4}(?:Church|School|Fellowship|Chapel|Academy|College|Scouts|Guides|Club|Association|Ministries|Mission))(\s+(?:youth group|youth|men's group|women's group|staff|leaders|retreat))?/.exec(text);
  if (named) return `${named[1]}${named[2] ?? ""}`.replace(/\s+/g, " ").replace(/^(The|Our|From|At)\s+/, "").trim();
  return senderName?.trim() ? `${senderName.trim()}'s group` : null;
}

const ABOUT_A_GROUP =
  /\b(rent|rental|rentals|book the (?:lodge|camp|site|retreat)|group booking|(?:youth|church|school|scout|women's|men's) group|our group|group of \d|retreat|family reunion)\b/i;
const WANTS_TO_STAY =
  /\b(book|booking|rent|rental|rentals|rates?|availab\w+|host|bring|space for|room for|quote|hold)\b/i;

/** The no-AI version: a group enquiry when the email is about a group and about staying. */
export function readEnquiryOffline(text: string, today: string, senderName?: string | null): GroupEnquiry | null {
  if (!ABOUT_A_GROUP.test(text) || !WANTS_TO_STAY.test(text)) return null;
  // A parent asking about their own child on a retreat isn't booking one.
  if (/\bmy (?:son|daughter|child|kid|camper)\b/i.test(text)) return null;
  const { arrival, departure } = findDates(text, today);
  return cleanEnquiry({
    group_name: findGroupName(text, senderName),
    arrival_date: arrival,
    departure_date: departure,
    headcount: findHeadcount(text),
  });
}
