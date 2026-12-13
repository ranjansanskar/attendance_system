"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/fees", label: "Dues" },
  { href: "/admin/fees/followups", label: "Follow-ups" },
  { href: "/admin/fees/report", label: "Report" },
  { href: "/admin/fees/plans", label: "Fee setup" },
  { href: "/admin/fees/accounts", label: "Accounts & settings" },
];

/** Section menu for the fees pages. */
export function FeesTabs({ followupsDue }: { followupsDue: number }) {
  const path = usePathname();
  const active = (href: string) => (href === "/admin/fees" ? path === href || path.startsWith("/admin/fees/students") : path.startsWith(href));
  return (
    <nav aria-label="Fees" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-zinc-200 px-1 print:hidden dark:border-zinc-800">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active(t.href) ? "page" : undefined}
          className={`-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-[3px] px-3 text-sm font-semibold whitespace-nowrap transition ${
            active(t.href) ? "border-amber-500 text-blue-900 dark:text-white" : "border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          }`}
        >
          {t.label}
          {t.href === "/admin/fees/followups" && followupsDue > 0 && (
            <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{followupsDue}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
