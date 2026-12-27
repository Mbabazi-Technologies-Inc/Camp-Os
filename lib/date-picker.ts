// Date and time sums for the pickers. Dates are YYYY-MM-DD and times HH:MM (24 hour), the way forms send
// them; all date maths is in UTC so a clock change never skips or repeats a day.

const DAY_MS = 86_400_000;

function parse(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function toISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toISO(new Date(parse(iso).getTime() + days * DAY_MS));
}

/** The same day in another month, or that month's last day when it is shorter. */
export function addMonths(iso: string, months: number): string {
  const date = parse(iso);
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(date.getUTCDate(), last));
  return toISO(first);
}

/** The month holding `iso`, as weeks starting on Sunday. Days outside the month are null. */
export function monthWeeks(iso: string): (string | null)[][] {
  const month = iso.slice(0, 7);
  const first = `${month}-01`;
  const start = addDays(first, -parse(first).getUTCDay());
  const weeks: (string | null)[][] = [];
  for (let day = start; day.slice(0, 7) <= month; day = addDays(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)).map((d) => (d.startsWith(month) ? d : null)));
  }
  return weeks;
}

/** Keeps a date inside the allowed range. */
export function clampDate(iso: string, min?: string, max?: string): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

function format(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(parse(iso));
}

/** "Jan 9, 2026" */
export function shortDate(iso: string): string {
  return format(iso, { month: "short", day: "numeric", year: "numeric" });
}

/** "Fri" */
export function weekday(iso: string): string {
  return format(iso, { weekday: "short" });
}

/** "Friday, January 9, 2026", for screen readers. */
export function longDate(iso: string): string {
  return format(iso, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

/** "January 2026" */
export function monthTitle(iso: string): string {
  return format(iso, { month: "long", year: "numeric" });
}

export type ClockTime = { hour: number; minute: number; pm: boolean };

/** "15:05" (or "15:05:00", as the database returns it) to 3, 5, pm. */
export function parseTime(value: string): ClockTime | null {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minute = Number(match[2]);
  if (hours > 23 || minute > 59) return null;
  return { hour: hours % 12 || 12, minute, pm: hours >= 12 };
}

export function toTimeValue({ hour, minute, pm }: ClockTime): string {
  return `${String((hour % 12) + (pm ? 12 : 0)).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** "3:05 PM" */
export function clockLabel(time: ClockTime): string {
  return `${time.hour}:${String(time.minute).padStart(2, "0")} ${time.pm ? "PM" : "AM"}`;
}

/** Before AM or PM is chosen, guess the camp day: 7 to 11 is morning, 12 to 6 is afternoon. */
export function likelyPm(hour: number): boolean {
  return hour === 12 || hour < 7;
}
