"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SidebarChannel } from "@/lib/chat";

const SECTIONS = [
  { kind: "standing", title: "Channels" },
  { kind: "retreat_group", title: "Groups" },
  { kind: "summer", title: "Summer" },
  { kind: "direct", title: "Messages" },
] as const;

/** The list of conversations, shown beside an open one so it's one click to switch. */
export function ChannelRail({ channels }: { channels: SidebarChannel[] }) {
  const pathname = usePathname();
  if (!pathname.startsWith("/chat/")) return null;
  return (
    <nav aria-label="Conversations" className="hidden w-60 shrink-0 flex-col gap-5 overflow-y-auto px-4 py-6 md:sticky md:top-0 md:flex md:h-screen lg:pl-7">
      {SECTIONS.map(({ kind, title }) => {
        const list = channels.filter((c) => c.kind === kind);
        if (list.length === 0) return null;
        return (
          <div key={kind}>
            <p className="px-3 pb-1 text-sm font-bold text-foreground">{title}</p>
            {list.map((channel) => {
              const href = `/chat/${channel.name}`;
              const active = pathname === href;
              return (
                <Link
                  key={channel.id}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-10 items-center gap-2 rounded-full px-3 ${
                    active ? "bg-primary text-white" : channel.unread ? "font-bold hover:bg-primary-soft" : "text-muted hover:bg-primary-soft"
                  }`}
                >
                  <span className="truncate">{channel.label}</span>
                  {channel.unread > 0 && (
                    <span className="ml-auto min-w-6 rounded-full bg-accent px-1.5 text-center text-[13px] font-bold leading-6 text-foreground">{channel.unread}</span>
                  )}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
