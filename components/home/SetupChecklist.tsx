import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/Button";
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
    timingLine = `First reply approved ${formatMinutes(timing.firstApprovalMinutes)} after you signed up.`;
  } else if (timing?.elapsedMinutes != null) {
    timingLine = `The aim is your first reply in under ${TARGET_MINUTES} minutes.`;
  }

  return (
    <Card className="mb-8 p-5 md:p-8">
      <section aria-labelledby="setup-checklist-title" data-testid="setup-checklist">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="setup-checklist-title" className="text-xl font-bold tracking-[-0.02em]">
              {complete ? "You're set up" : `Set up ${brand.name}`}
            </h2>
            <p className="mt-1 text-muted">
              {doneCount} of {requiredCount} done. {timingLine ?? "Each step ticks itself off."}
            </p>
          </div>
          <form action={dismiss} className="shrink-0">
            <SubmitButton pendingText="Hiding..." variant="ghost" aria-label="Hide setup checklist" className="!px-3">Hide</SubmitButton>
          </form>
        </div>
        <div
          className="mt-4 h-2 overflow-hidden rounded-full bg-[#b4c8bd]"
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
        </div>
        <ol className="mt-3 divide-y divide-border">
          {steps.map((step) => (
            <li key={step.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5" data-step={step.id} data-done={step.done}>
              <Link href={step.href} className="group flex min-w-0 flex-1 basis-64 items-start gap-3">
                {step.done ? (
                  <CheckCircle2 size={23} className="mt-0.5 shrink-0 text-forest" aria-label="Done" />
                ) : (
                  <Circle size={23} className="mt-0.5 shrink-0 text-muted" aria-label="Not done yet" />
                )}
                <span className="min-w-0">
                  <span className={`block font-semibold ${step.done ? "text-muted line-through" : "group-hover:underline"}`}>
                    {step.label}
                    {step.progress && <span className="ml-1.5 font-medium text-muted">({step.progress})</span>}
                  </span>
                  {!step.done && <span className="block text-muted">{step.hint}</span>}
                </span>
              </Link>
              {step.id === "answers" && !step.done && (
                <div className="flex flex-wrap gap-2">
                  <LinkButton href="/knowledge-base/import">Bring in from our website</LinkButton>
                  {showStarterPack && (
                    <form action={addStarterPack}>
                      <SubmitButton pendingText="Adding..." variant="secondary">Start with common answers</SubmitButton>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </Card>
  );
}
