import { Loading, Skeleton } from "@/components/ui/Skeleton";

// A conversation loading: its name, a few messages, and the message box.
export default function ChannelLoading() {
  return (
    <Loading className="flex min-h-[calc(100dvh-3.5rem)] flex-col md:min-h-screen">
      <div className="px-4 pb-3 pt-2 md:px-6 md:pt-5">
        {/* On a phone the back arrow sits to the left of the name. */}
        <div className="pl-10 md:pl-0">
          <Skeleton className="h-[30px] w-44 md:h-[37px] md:w-60" />
          <Skeleton className="mt-1.5 h-5 w-64 max-w-full" />
        </div>
      </div>
      <div className="flex-1 space-y-6 px-4 py-6 md:px-6">
        {["w-3/4", "w-1/2", "w-3/5", "w-1/3"].map((width) => (
          <div key={width} className="flex gap-3">
            <Skeleton className="h-9 w-9 shrink-0 !rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className={`h-5 ${width}`} />
            </div>
          </div>
        ))}
      </div>
      <div className="sticky bottom-24 px-4 pb-1 md:bottom-0 md:px-6 md:pb-5">
        <div className="h-[60px] rounded-full border border-border bg-surface" />
      </div>
    </Loading>
  );
}
