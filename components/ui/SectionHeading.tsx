import Link from "next/link";
import type { LucideIcon } from "lucide-react";

/** A list's heading: a title, an optional count and a link to see more. */
export function SectionHeading({
  title,
  count,
  href,
  linkLabel = "View all",
}: {
  title: string;
  count?: number;
  href?: string;
  linkLabel?: string;
  /** Kept for older call sites; headings are words only. */
  icon?: LucideIcon;
  tone?: "primary" | "accent" | "forest" | "danger";
}) {
  return (
    <div className="mb-3 flex items-baseline gap-2.5">
      <h2 className="text-xl font-bold tracking-[-0.02em] text-foreground">{title}</h2>
      {count !== undefined && count > 0 && <span className="font-semibold text-muted">{count}</span>}
      {href && (
        <Link href={href} className="ml-auto py-1 font-semibold text-foreground underline decoration-primary/30 underline-offset-4 hover:decoration-primary">
          {linkLabel}
        </Link>
      )}
    </div>
  );
}
