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
    timingLine = `First reply checked ${formatMinutes(timing.firstApprovalMinutes)} after you signed up${
      timing.withinTarget ? "." : ` (the aim is under ${TARGET_MINUTES} minutes).`
    }`;
  } else if (timing?.elapsedMinutes != null) {
    timingLine = `Started ${formatMinutes(timing.elapsedMinutes)} ago. Most camps get here in under ${TARGET_MINUTES} minutes.`;
  }

  return (
    <Card className="mb-8 p-5 md:p-8">
      <section aria-labelledby="setup-checklist-title" data-testid="setup-checklist">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="setup-checklist-title" className="text-xl font-bold tracking-[-0.02em]">
              {complete ? "You're set up" : `Set up ${brand.name}`}
            </h2>
            <p className="mt-1">
              {complete
                ? "Your camp's answers are in and you've checked your first replies."
                : "A few steps, and replies are written from what your camp tells parents. Each one ticks itself off."}
            </p>
          </div>
          <form action={dismiss} className="shrink-0">
            <SubmitButton pendingText="…" variant="ghost" aria-label="Hide setup checklist" className="!px-2">
              <X size={18} />
            </SubmitButton>
          </form>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-forest transition-all" style={{ width: `${percent}%` }} />
          </div>
          <span className="shrink-0 text-[15px] text-muted">
            {doneCount} of {requiredCount} done
          </span>
        </div>
        {timingLine && <p className="mt-2 text-[15px] text-muted">{timingLine}</p>}

        <ol className="mt-4 divide-y divide-border">
          {steps.map((step) => (
            <li key={step.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-step={step.id} data-done={step.done}>
              <Link href={step.href} className="group flex min-w-0 items-start gap-3">
                {step.done ? (
                  <CheckCircle2 size={22} className="shrink-0 text-forest" aria-label="Done" />
                ) : (
                  <Circle size={22} className="shrink-0 text-muted" aria-label="Not done yet" />
                )}
                <span className="min-w-0">
                  <span
                    className={`block font-semibold ${
                      step.done ? "text-muted line-through" : "group-hover:underline"
                    }`}
                  >
                    {step.label}
                    {step.progress && <span className="ml-1.5 font-normal text-muted">({step.progress})</span>}
                  </span>
                  {!step.done && <span className="block text-[15px] text-muted">{step.hint}</span>}
                </span>
              </Link>
              {step.id === "answers" && showStarterPack && !step.done && (
                <form action={addStarterPack} className="shrink-0">
                  <SubmitButton pendingText="Adding..." variant="secondary">
                    Start with common answers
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
