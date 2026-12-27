import { Home, Mail, Menu, MessageSquareText, SquareCheck, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
}

/** The menu across the top on a computer. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Today" },
  { href: "/email-assistant", label: "Inbox" },
  { href: "/tasks", label: "Tasks" },
  { href: "/knowledge-base", label: "Camp answers" },
  { href: "/groups", label: "Groups" },
  { href: "/people", label: "People" },
  { href: "/chat", label: "Team" },
];

/** The phone's bottom bar: the rest lives under More. */
export const MOBILE_NAV_ITEMS: (NavItem & { icon: LucideIcon })[] = [
  { href: "/dashboard", label: "Today", icon: Home },
  { href: "/email-assistant", label: "Inbox", icon: Mail },
  { href: "/knowledge-base", label: "Answers", icon: MessageSquareText },
  { href: "/tasks", label: "Tasks", icon: SquareCheck },
  { href: "/more", label: "More", icon: Menu },
];

/** Checking one email takes the whole phone screen, with its own buttons in place of the menus. */
export function isCheckingEmail(pathname: string): boolean {
  return /^\/email-assistant\/(?!new$)[^/]+$/.test(pathname);
}
