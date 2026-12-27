"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CalendarDays, Clock } from "lucide-react";

export type PickerLook = "field" | "pill";

const looks: Record<PickerLook, string> = {
  field: "h-11 rounded-xl border-primary/30 bg-surface px-3 text-base",
  pill: "h-10 rounded-full border-transparent bg-surface-muted px-3.5 text-sm font-medium hover:border-border",
};

/**
 * The value a picker holds. Until someone picks, it follows the saved value, and a
 * form reset (which also happens after a save) puts it back to that.
 */
export function usePickedValue(saved: string, onChange?: (value: string) => void) {
  const [picked, setPicked] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => setPicked(null);
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);
  // When the parent holds the value (onChange), `saved` is always the current one.
  const value = onChange ? saved : (picked ?? saved);
  return { value, input, change: onChange ?? setPicked };
}

/** Opens a picker next to its button on a computer, and from the bottom of the screen on a phone. */
export function usePickerSheet() {
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const dialog = sheet.current;
    const anchor = button.current;
    if (!open || !dialog || !anchor) return;
    dialog.showModal();
    const place = () => {
      if (window.innerWidth < 640) {
        dialog.style.left = dialog.style.top = "";
        return;
      }
      const at = anchor.getBoundingClientRect();
      const { width, height } = dialog.getBoundingClientRect();
      const below = at.bottom + 8;
      const top = below + height <= window.innerHeight - 8 ? below : at.top - height - 8;
      dialog.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`;
      dialog.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
    };
    place();
    dialog.querySelector<HTMLElement>("[data-start]")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  return { button, sheet, open, show: () => setOpen(true), close: () => sheet.current?.close(), closed: () => setOpen(false) };
}

export function PickerButton({
  id,
  label,
  text,
  weekday,
  empty,
  look,
  icon,
  open,
  onClick,
  ref,
}: {
  id?: string;
  label: string;
  text: string | null;
  /** Shown before the date where there is room for it. */
  weekday?: string;
  empty: string;
  look: PickerLook;
  icon: "date" | "time";
  open: boolean;
  onClick: () => void;
  ref: RefObject<HTMLButtonElement | null>;
}) {
  const Icon = icon === "date" ? CalendarDays : Clock;
  return (
    <button
      ref={ref}
      id={id}
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`${label}: ${weekday ? `${weekday}, ` : ""}${text ?? empty}`}
      className={`flex w-full min-w-0 items-center gap-2 border text-left text-foreground transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/40 ${looks[look]} ${open ? "!border-primary" : ""}`}
    >
      <Icon size={16} className="shrink-0 text-muted" aria-hidden />
      <span className={`truncate ${text ? "" : "text-muted"}`}>{text && weekday && <span className="max-sm:hidden">{weekday}, </span>}{text ?? empty}</span>
    </button>
  );
}

export function PickerSheet({
  label,
  onClosed,
  children,
  ref,
}: {
  label: string;
  onClosed: () => void;
  children: ReactNode;
  ref: RefObject<HTMLDialogElement | null>;
}) {
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onClose={onClosed}
      // The sheet's own contents fill it, so a press on the dialog itself is a press outside.
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-3xl bg-surface p-0 text-foreground shadow-dock backdrop:bg-primary/40 sm:inset-auto sm:w-[22rem] sm:rounded-3xl sm:backdrop:bg-transparent"
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-4">{children}</div>
    </dialog>
  );
}

export const quietButton =
  "h-11 rounded-full px-4 text-[15px] font-semibold text-foreground hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40";
