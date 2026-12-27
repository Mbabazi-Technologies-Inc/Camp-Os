import type { LucideIcon } from "lucide-react";

/** The top of every page: a large title, one line of context and the page's main action. */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  /** Kept for older call sites; the header is words only. */
  icon?: LucideIcon;
  eyebrow?: string;
}) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 md:mb-9">
      <div className="min-w-0 max-w-2xl">
        <h1 className="text-3xl font-bold leading-[1.1] tracking-[-0.03em] text-foreground [overflow-wrap:anywhere] md:text-[42px]">{title}</h1>
        {description && <p className="mt-2 text-base text-muted md:text-lg">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}
