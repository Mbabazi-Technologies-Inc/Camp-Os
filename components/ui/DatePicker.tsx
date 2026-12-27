"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, addMonths, clampDate, longDate, monthTitle, monthWeeks, shortDate, weekday } from "@/lib/date-picker";
import { todayISODate } from "@/lib/dates";
import { PickerButton, PickerSheet, quietButton, usePickedValue, usePickerSheet, type PickerLook } from "./PickerSheet";

/** A date field: shows the day in words and opens a large calendar. Submits YYYY-MM-DD, or "" for no date. */
export function DatePicker({
  id,
  name,
  label,
  value: saved = "",
  onChange,
  min,
  max,
  required = false,
  look = "field",
}: {
  id?: string;
  name: string;
  label: string;
  /** The saved date. With `onChange` the parent holds the value instead. */
  value?: string;
  onChange?: (value: string) => void;
  min?: string;
  max?: string;
  /** Hides "No date". */
  required?: boolean;
  look?: PickerLook;
}) {
  const { value, input, change } = usePickedValue(saved, onChange);
  const { button, sheet, open, show, close, closed } = usePickerSheet();
  const pick = (next: string) => {
    change(next);
    close();
  };

  return (
    <>
      <input ref={input} type="hidden" name={name} value={value} />
      <PickerButton ref={button} id={id} label={label} text={value ? shortDate(value) : null} weekday={value ? weekday(value) : undefined} empty="No date" look={look} icon="date" open={open} onClick={show} />
      {open && (
        <PickerSheet ref={sheet} label={label} onClosed={closed}>
          <Calendar value={value} min={min} max={max} required={required} onPick={pick} />
        </PickerSheet>
      )}
    </>
  );
}

function Calendar({ value, min, max, required, onPick }: { value: string; min?: string; max?: string; required: boolean; onPick: (value: string) => void }) {
  const today = todayISODate();
  const [day, setDay] = useState(() => clampDate(value || today, min, max));
  const grid = useRef<HTMLTableElement>(null);
  const moveFocus = useRef(false);
  const allowed = (d: string) => clampDate(d, min, max) === d;

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
  }, [day]);

  function onKeyDown(e: React.KeyboardEvent) {
    const next = {
      ArrowLeft: () => addDays(day, -1),
      ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7),
      ArrowDown: () => addDays(day, 7),
      PageUp: () => addMonths(day, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(day, e.shiftKey ? 12 : 1),
    }[e.key];
    if (!next) return;
    e.preventDefault();
    moveFocus.current = true;
    setDay(clampDate(next(), min, max));
  }

  const month = day.slice(0, 7);
  const weeks = monthWeeks(day);
  const arrow = "flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-30";

  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" className={arrow} disabled={Boolean(min && min.slice(0, 7) >= month)} onClick={() => setDay(clampDate(addMonths(day, -1), min, max))}>
          <ChevronLeft size={20} />
        </button>
        <p className="text-lg font-bold tracking-[-0.01em]" aria-live="polite">{monthTitle(day)}</p>
        <button type="button" aria-label="Next month" className={arrow} disabled={Boolean(max && max.slice(0, 7) <= month)} onClick={() => setDay(clampDate(addMonths(day, 1), min, max))}>
          <ChevronRight size={20} />
        </button>
      </div>
      <table ref={grid} role="grid" className="w-full table-fixed border-collapse text-center" onKeyDown={onKeyDown}>
        <thead>
          <tr>
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <th key={d} scope="col" className="pb-1 text-sm font-semibold text-muted">{d}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w} className="h-11">
              {week.map((d, i) => (
                <td key={i} aria-selected={d ? d === value : undefined} className="p-0">
                  {d && (
                    <button
                      type="button"
                      data-day={d}
                      data-start={d === day ? "" : undefined}
                      tabIndex={d === day ? 0 : -1}
                      disabled={!allowed(d)}
                      aria-label={longDate(d)}
                      aria-current={d === today ? "date" : undefined}
                      onClick={() => onPick(d)}
                      className={`mx-auto flex h-11 w-11 items-center justify-center rounded-full text-base transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary disabled:text-muted/40 ${
                        d === value
                          ? "bg-primary font-bold text-white"
                          : d === today
                            ? "bg-primary-soft font-bold hover:bg-border"
                            : "enabled:hover:bg-surface-muted"
                      }`}
                    >
                      {Number(d.slice(8))}
                    </button>
                  )}
                </td>
              ))}
            </tr>
          ))}
          {/* Always six rows tall, so the arrows stay put from month to month. */}
          {Array.from({ length: 6 - weeks.length }, (_, i) => (
            <tr key={`blank-${i}`} aria-hidden className="h-11">
              <td colSpan={7} />
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex justify-between border-t border-border pt-2">
        <button type="button" className={quietButton} disabled={!allowed(today)} onClick={() => onPick(today)}>
          Today
        </button>
        {!required && (
          <button type="button" className={quietButton} onClick={() => onPick("")}>
            No date
          </button>
        )}
      </div>
    </>
  );
}
