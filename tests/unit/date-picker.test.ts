import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, addMonths, clampDate, clockLabel, likelyPm, monthWeeks, parseTime, shortDate, toTimeValue, weekday } from "@/lib/date-picker";

test("days and months roll over, including short months and clock changes", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-08", 1), "2026-03-09"); // clocks go forward
  assert.equal(addDays("2026-11-01", 1), "2026-11-02"); // clocks go back
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2026-01-15", -1), "2025-12-15");
});

test("a month is laid out in full weeks from Sunday", () => {
  for (const month of ["2026-02", "2026-08", "2026-12", "2028-02"]) {
    const weeks = monthWeeks(`${month}-10`);
    assert.ok(weeks.every((week) => week.length === 7));
    const days = weeks.flat().filter((d): d is string => d !== null);
    const [y, m] = month.split("-").map(Number);
    assert.equal(days.length, new Date(Date.UTC(y, m, 0)).getUTCDate());
    assert.equal(days[0], `${month}-01`);
    weeks.forEach((week) => week.forEach((day, i) => day && assert.equal(new Date(`${day}T00:00:00Z`).getUTCDay(), i)));
  }
  assert.equal(monthWeeks("2026-02-01").length, 4); // starts on a Sunday, 28 days
});

test("dates stay inside the allowed range", () => {
  assert.equal(clampDate("2026-01-01", "2026-01-05"), "2026-01-05");
  assert.equal(clampDate("2026-02-01", undefined, "2026-01-05"), "2026-01-05");
  assert.equal(clampDate("2026-01-03", "2026-01-01", "2026-01-05"), "2026-01-03");
  assert.equal(`${weekday("2026-01-09")}, ${shortDate("2026-01-09")}`, "Fri, Jan 9, 2026");
});

test("times convert both ways, including noon and midnight", () => {
  for (const [value, label] of [["00:00", "12:00 AM"], ["07:10", "7:10 AM"], ["12:00", "12:00 PM"], ["12:30", "12:30 PM"], ["15:05", "3:05 PM"], ["23:59", "11:59 PM"]]) {
    const time = parseTime(value)!;
    assert.equal(clockLabel(time), label);
    assert.equal(toTimeValue(time), value);
  }
  assert.equal(toTimeValue(parseTime("15:05:00")!), "15:05");
  assert.equal(parseTime(""), null);
  assert.equal(parseTime("25:00"), null);
});

test("an hour picked on its own lands in the camp day", () => {
  assert.deepEqual([7, 9, 11].map(likelyPm), [false, false, false]);
  assert.deepEqual([12, 1, 6].map(likelyPm), [true, true, true]);
});
