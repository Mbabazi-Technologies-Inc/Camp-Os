export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

/** Wraps every loading screen. Keep each one the same shape as its page: tests/e2e/loading.spec.ts compares them. */
export function Loading({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-label="Loading" className={`loading ${className}`}>
      {children}
    </div>
  );
}

/** The shape of a PageHeader: a large title and a line of context, straight on the page. */
export function HeaderSkeleton() {
  return (
    <div className="mb-7 md:mb-9">
      <Skeleton className="h-[33px] w-48 md:h-[46px] md:w-72" />
      <Skeleton className="mt-3 h-5 w-72 max-w-full" />
    </div>
  );
}

/** Rows of a list: two lines of text each. */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2.5 py-4">
          <Skeleton className={`h-5 ${["w-2/5", "w-1/3", "w-1/2", "w-1/4", "w-2/5"][i % 5]}`} />
          <Skeleton className={`h-4 ${["w-3/4", "w-3/5", "w-2/3", "w-3/4", "w-1/2"][i % 5]}`} />
        </div>
      ))}
    </div>
  );
}

export function ListPageSkeleton() {
  return (
    <Loading>
      <HeaderSkeleton />
      <div className="rounded-3xl bg-surface px-5 py-3 md:px-8 md:py-5">
        <RowsSkeleton />
      </div>
    </Loading>
  );
}
