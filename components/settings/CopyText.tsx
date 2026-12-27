"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";

/** A value to copy somewhere else, with a button that says honestly whether it worked. */
export function CopyText({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <code className="min-w-0 flex-1 basis-64 select-all rounded-xl bg-background px-4 py-3 font-sans font-semibold [overflow-wrap:anywhere]">{value}</code>
      <Button
        type="button"
        variant="primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setState("copied");
          } catch {
            setState("failed");
          }
          setTimeout(() => setState("idle"), 2500);
        }}
      >
        <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Select it and copy" : label}</span>
      </Button>
    </div>
  );
}
