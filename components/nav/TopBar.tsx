"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { brand } from "@/lib/brand";
import { Settings } from "lucide-react";
import { QuickSwitcherIconButton } from "./QuickSwitcher";
import { isCheckingEmail } from "./nav-items";

/** The phone's top bar. */
export function TopBar({ campName }: { campName: string | null }) {
  const pathname = usePathname();
  if (isCheckingEmail(pathname)) return null;
  return (
    <header data-app-chrome
      className="sticky top-0 z-20 flex items-center justify-between bg-background/95 px-4 backdrop-blur md:hidden"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <p className="flex h-14 min-w-0 items-center text-lg font-bold tracking-[-0.02em] text-foreground">
        <span className="truncate">{campName ?? brand.name}</span>
      </p>
      <div className="flex items-center gap-1">
        <QuickSwitcherIconButton />
        <Link href="/settings" aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-full text-foreground hover:bg-primary-soft">
          <Settings size={20} />
        </Link>
      </div>
    </header>
  );
}
