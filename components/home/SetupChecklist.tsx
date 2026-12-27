import Link from "next/link";
import { CheckCircle2, Circle, X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { brand } from "@/lib/brand";
import { formatMinutes, TARGET_MINUTES, type SetupChecklist as Checklist } from "@/lib/setup-checklist";

export function SetupChecklist({
  checklist,
  dismiss,
  addStarterPack,
  showStarterPack,
}: {
  checklist: Checklist;
  dismiss: () => Promise<void>;
  addStarterPack: () => Promise<void>;
  showStarterPack: boolean;
}) {
  const { steps, doneCount, requiredCount, percent, complete, timing } = checklist;

  let timingLine: string | null = null;
  if (timing?.firstApprovalMinutes != null) {
    timingLine = `First draft approved ${formatMinutes(timing.firstApprovalMinutes)} after you signed up${
      timing.withinTarget ? "." : ` (the aim is under ${TARGET_MINUTES} minutes).`
    }`;
  } else if (timing?.elapsedMinutes != null) {
    timingLine = `Started ${formatMinutes(timing.elapsedMinutes)} ago. Most camps get here in under ${TARGET_MINUTES} minutes.`;
  }

  return (
    <Card className="p-4 mb-5">
      <section aria-labelledby="setup-checklist-title" data-testid="setup-checklist">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p id="setup-checklist-title" className="font-semibold text-foreground">
              {complete ? "You're set up" : `Set up ${brand.name}`}
            </p>
            <p className="text-sm text-muted">
              {complete
                ? "Your camp's answers are in and you've approved your first drafts."
                : "A few steps to your first approved draft. Each one ticks itself off."}
            </p>
          </div>
          <form action={dismiss} className="shrink-0">
            <SubmitButton pendingText="…" variant="ghost" aria-label="Hide setup checklist" className="!px-2">
              <X size={18} />
            </SubmitButton>
          </form>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
          </div>
          <span className="shrink-0 text-xs font-medium text-muted">
            {doneCount} of {requiredCount} done
          </span>
        </div>
        {timingLine && <p className="mt-2 text-xs text-muted">{timingLine}</p>}

        <ol className="mt-3 space-y-2.5">
          {steps.map((step) => (
            <li key={step.id} className="flex items-start justify-between gap-2" data-step={step.id} data-done={step.done}>
              <Link href={step.href} className="group flex min-w-0 items-start gap-2.5">
                {step.done ? (
                  <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-primary" aria-label="Done" />
                ) : (
                  <Circle size={19} className="mt-0.5 shrink-0 text-border" aria-label="Not done yet" />
                )}
                <span className="min-w-0">
                  <span
                    className={`block text-sm ${
                      step.done ? "text-muted line-through" : "text-foreground group-hover:text-primary"
                    }`}
                  >
                    {step.label}
                    {step.progress && <span className="ml-1.5 text-xs font-medium text-muted">({step.progress})</span>}
                  </span>
                  {!step.done && <span className="block text-xs text-muted">{step.hint}</span>}
                </span>
              </Link>
              {step.id === "answers" && showStarterPack && !step.done && (
                <form action={addStarterPack} className="shrink-0">
                  <SubmitButton pendingText="Adding..." variant="secondary">
                    Add starter pack
                  </SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ol>
      </section>
    </Card>
  );
}
