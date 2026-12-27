"use client";

import { usePathname } from "next/navigation";

// Pages get a centred, padded column; an open conversation uses the full width.
export function MainFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const fullBleed = pathname.startsWith("/chat/");
  if (fullBleed) return <main className="w-full min-w-0 flex-1">{children}</main>;
  return (
    <main className="w-full min-w-0 flex-1">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-5 pb-28 md:px-8 md:py-10">{children}</div>
    </main>
  );
}
