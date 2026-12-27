"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { NotificationToggle } from "@/components/chat/ChatNotifier";
import { brand } from "@/lib/brand";
import { NAV_ITEMS, navFor } from "./nav-items";
import { QuickSwitcherIconButton } from "./QuickSwitcher";
import { StatusPicker } from "./StatusPicker";

/** The computer menu: the product, seven plain words, and the camp you're in. */
export function TopNav({
  campName,
  userName,
  roleLabel,
  badges = {},
  readsInbox,
  status = null,
}: {
  campName: string | null;
  userName: string;
  roleLabel: string;
  badges?: Record<string, number>;
  readsInbox: boolean;
  /** My status for today, if I've set one. */
  status?: { emoji: string; text: string } | null;
}) {
  const pathname = usePathname();
  return (
    <header data-app-chrome className="hidden flex-wrap items-center gap-x-6 gap-y-3 px-6 pt-5 md:flex lg:px-10">
      <Link href="/dashboard" className="text-[21px] font-bold tracking-[-0.02em] text-foreground lg:min-w-44">
        {brand.name}
      </Link>
      <nav aria-label="Main" className="order-3 flex w-full flex-wrap gap-0.5 font-semibold xl:order-none xl:w-auto xl:flex-1 xl:justify-center">
        {navFor(NAV_ITEMS, readsInbox).map(({ href, label }) => {
          const active = pathname.startsWith(href);
          const count = badges[href] ?? 0;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 transition-colors ${
                active ? "bg-primary text-white" : "text-foreground hover:bg-primary-soft"
              }`}
            >
              {label}
              {count > 0 && (
                <span className={`min-w-6 rounded-full px-1.5 text-center text-[13px] font-bold leading-6 ${active ? "bg-white/20" : "bg-accent text-foreground"}`}>
                  {count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-1 xl:ml-0">
        <QuickSwitcherIconButton />
        <details className="group/me relative">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full px-3 font-semibold text-foreground hover:bg-primary-soft [&::-webkit-details-marker]:hidden">
            <span className="max-w-48 truncate">{campName ?? brand.name}</span>
            <ChevronDown size={17} aria-hidden className="transition-transform group-open/me:rotate-180" />
          </summary>
          <div className="absolute right-0 top-13 z-40 flex w-72 flex-col gap-1 rounded-3xl bg-surface p-3 shadow-dock">
            <div className="px-3 pb-2 pt-1">
              <p className="font-bold text-foreground">{userName}</p>
              <p className="text-sm text-muted">{roleLabel}</p>
            </div>
            <StatusPicker status={status} />
            <Link href="/settings" className="flex min-h-11 items-center rounded-xl px-3 font-medium hover:bg-surface-muted">
              Settings
            </Link>
            <NotificationToggle className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-left font-medium hover:bg-surface-muted" />
            <form action={signOut}>
              <button type="submit" className="flex min-h-11 w-full items-center rounded-xl px-3 font-medium hover:bg-surface-muted">
                Sign out
              </button>
            </form>
          </div>
        </details>
      </div>
    </header>
  );
}
