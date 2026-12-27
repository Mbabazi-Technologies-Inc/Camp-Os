"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MOBILE_NAV_ITEMS, isCheckingEmail, navFor } from "./nav-items";

// Pages reached from More, so More lights up on them.
const UNDER_MORE = ["/more", "/groups", "/people", "/chat", "/settings", "/search"];

/** The phone's bottom bar. */
export function BottomNav({ badges = {}, readsInbox }: { badges?: Record<string, number>; readsInbox: boolean }) {
  const pathname = usePathname();
  if (isCheckingEmail(pathname)) return null;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-border bg-surface px-1.5 pt-2 md:hidden"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0.375rem)" }}
    >
      {navFor(MOBILE_NAV_ITEMS, readsInbox).map(({ href, label, icon: Icon }) => {
        const active = href === "/more" ? UNDER_MORE.some((p) => pathname.startsWith(p)) : pathname.startsWith(href);
        // Team chat lives under More, so its unread count shows there.
        const count = badges[href === "/more" ? "/chat" : href] ?? 0;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-14 flex-col items-center gap-1 text-[13px] font-semibold ${active ? "text-foreground" : "text-muted"}`}
          >
            <span className={`relative flex h-[34px] w-[60px] items-center justify-center rounded-full ${active ? "bg-primary text-white" : ""}`}>
              <Icon size={23} aria-hidden />
              {count > 0 && (
                <span className="absolute -top-1 right-0.5 min-w-5 rounded-full bg-accent px-1 text-center text-[13px] font-bold leading-5 text-foreground">{count}</span>
              )}
            </span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
