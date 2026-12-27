"use client";

import { clockLabel, likelyPm, parseTime, toTimeValue, type ClockTime } from "@/lib/date-picker";
import { Button } from "./Button";
import { PickerButton, PickerSheet, quietButton, usePickedValue, usePickerSheet, type PickerLook } from "./PickerSheet";

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

const choice = (on: boolean) =>
  `flex h-11 items-center justify-center rounded-full text-base transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${
    on ? "bg-primary font-bold text-white" : "hover:bg-surface-muted"
  }`;

/** A time field: tap the hour, the minutes, and AM or PM. Submits HH:MM, or "" for no time. */
export function TimePicker({
  id,
  name,
  label,
  value: saved = "",
  look = "field",
}: {
  id?: string;
  name: string;
  label: string;
  value?: string;
  look?: PickerLook;
}) {
  const { value, input, change } = usePickedValue(saved);
  const { button, sheet, open, show, close, closed } = usePickerSheet();
  const time = parseTime(value);
  const set = (next: Partial<ClockTime>) => {
    const hour = next.hour ?? time?.hour ?? 9;
    change(toTimeValue({ hour, minute: next.minute ?? time?.minute ?? 0, pm: next.pm ?? time?.pm ?? likelyPm(hour) }));
  };

  return (
    <>
      <input ref={input} type="hidden" name={name} value={time ? toTimeValue(time) : ""} />
      <PickerButton ref={button} id={id} label={label} text={time ? clockLabel(time) : null} empty="No time" look={look} icon="time" open={open} onClick={show} />
      {open && (
        <PickerSheet ref={sheet} label={label} onClosed={closed}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-2xl font-bold tracking-[-0.02em]" aria-live="polite">{time ? clockLabel(time) : "Pick a time"}</p>
            <div role="group" aria-label="Morning or afternoon" className="flex rounded-full bg-surface-muted p-1">
              {[false, true].map((pm) => (
                <button
                  key={String(pm)}
                  type="button"
                  aria-pressed={time?.pm === pm}
                  onClick={() => set({ pm })}
                  className={`h-10 rounded-full px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-primary ${time?.pm === pm ? "bg-primary text-white" : "text-muted"}`}
                >
                  {pm ? "PM" : "AM"}
                </button>
              ))}
            </div>
          </div>
          <p className="mb-1 text-sm font-semibold text-muted">Hour</p>
          <div role="group" aria-label="Hour" className="grid grid-cols-6 gap-1">
            {HOURS.map((hour) => (
              <button key={hour} type="button" data-start={hour === (time?.hour ?? 9) ? "" : undefined} aria-pressed={time?.hour === hour} onClick={() => set({ hour })} className={choice(time?.hour === hour)}>
                {hour}
              </button>
            ))}
          </div>
          <p className="mb-1 mt-3 text-sm font-semibold text-muted">Minutes</p>
          <div role="group" aria-label="Minutes" className="grid grid-cols-6 gap-1">
            {MINUTES.map((minute) => (
              <button key={minute} type="button" aria-pressed={time?.minute === minute} onClick={() => set({ minute })} className={choice(time?.minute === minute)}>
                :{String(minute).padStart(2, "0")}
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
            <button
              type="button"
              className={quietButton}
              onClick={() => {
                change("");
                close();
              }}
            >
              No time
            </button>
            <Button type="button" onClick={close}>Done</Button>
          </div>
        </PickerSheet>
      )}
    </>
  );
}
