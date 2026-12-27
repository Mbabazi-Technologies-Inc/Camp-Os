import { Loading, RowsSkeleton, Skeleton } from "@/components/ui/Skeleton";

// The shape of Today: the greeting, its button, then emails beside today's tasks.
export default function DashboardLoading() {
  return (
    <Loading>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-6 md:mb-14">
        <div className="max-w-3xl flex-1 basis-80">
          <Skeleton className="h-10 w-full md:h-14" />
          <Skeleton className="mt-2 h-10 w-3/5 md:h-14" />
          <Skeleton className="mt-5 h-6 w-4/5" />
        </div>
        <Skeleton className="h-14 w-full !rounded-full sm:w-44 md:h-[68px] md:w-56" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
        <div className="rounded-3xl bg-surface px-5 py-5 md:px-8 md:py-7">
          <Skeleton className="mb-3 h-7 w-48" />
          <RowsSkeleton rows={5} />
        </div>
        <div className="lg:pt-7">
          <Skeleton className="mb-3 h-7 w-40" />
          <RowsSkeleton rows={3} />
        </div>
      </div>
    </Loading>
  );
}
