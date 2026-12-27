import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, ClipboardCheck, MessagesSquare, LogOut, Settings, Trees, Users } from "lucide-react";
import { requireCamp } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { NotificationToggle } from "@/components/chat/ChatNotifier";

export const metadata: Metadata = { title: "More" };

const LINKS = [
  { href: "/chat", label: "Team chat", description: "Channels, groups and direct messages", icon: MessagesSquare },
  { href: "/groups", label: "Groups", description: "Bookings and groups", icon: Trees },
  { href: "/people", label: "People", description: "Campers, guardians and staff", icon: Users },
  { href: "/records", label: "For your board", description: "What was saved, and who approved it", icon: ClipboardCheck },
  { href: "/settings", label: "Settings", description: "Camp, email, team and your account", icon: Settings },
];

// The phone's "More" tab: everything that isn't in the bottom bar.
export default async function MorePage() {
  const { role } = await requireCamp();
  const links = role === "director" ? LINKS : LINKS.filter((link) => link.href !== "/records");
  return (
    <div>
      <PageHeader title="More" />
      <Card>
        <ul className="divide-y divide-border">
          {links.map(({ href, label, description, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-3 px-5 py-4 hover:bg-surface-muted/50">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Icon size={19} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-foreground">{label}</span>
                  <span className="block text-muted">{description}</span>
                </span>
                <ChevronRight size={18} className="text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <NotificationToggle className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-surface px-5 text-center font-semibold" />
      <form action={signOut} className="mt-4">
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-2 min-h-14 rounded-full bg-surface font-semibold text-danger"
        >
          <LogOut size={16} /> Sign out
        </button>
      </form>
    </div>
  );
}
