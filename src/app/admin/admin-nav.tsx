"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; external?: boolean };

/** Side menu links. Highlights the current section in saffron. */
export function AdminNav({ items }: { items: Item[] }) {
  const path = usePathname();
  const isActive = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  return (
    <nav aria-label="Main" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
      {items.map((n) => {
        const active = !n.external && isActive(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 shrink-0 items-center justify-between gap-2 rounded-xl px-3.5 text-sm whitespace-nowrap transition ${
              active ? "bg-amber-500 font-bold text-blue-900" : "font-medium text-blue-100 hover:bg-white/10"
            }`}
          >
            {n.label}
            {n.external && <span aria-hidden="true" className="text-blue-300">↗</span>}
          </Link>
        );
      })}
    </nav>
  );
}
