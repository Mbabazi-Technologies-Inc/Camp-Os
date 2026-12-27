"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/people/campers", label: "Campers" },
  { href: "/people/guardians", label: "Guardians" },
  { href: "/people/staff", label: "Staff" },
];

export function PeopleTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="People" className="mb-6 flex gap-1.5">
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full px-4 font-semibold ${active ? "bg-primary text-white" : "hover:bg-primary-soft"}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
