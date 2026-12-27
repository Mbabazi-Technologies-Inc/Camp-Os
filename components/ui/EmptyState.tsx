/** Shown when a list is empty: what it means and what to do next. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="text-xl font-bold tracking-[-0.02em] text-foreground">{title}</p>
      {description && <p className="mx-auto mt-1.5 max-w-md text-muted">{description}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
