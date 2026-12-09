import Link from "next/link";
import { isAdminRole, requireStaff, ROLE_LABEL } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { Logo } from "@/components/logo";
import { AdminNav } from "./admin-nav";
import { ThemeToggle } from "@/components/theme-toggle";

const NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/today", label: "Attendance" },
  { href: "/admin/batches", label: "Batches" },
  { href: "/admin/students", label: "Students" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/fees", label: "Fees", adminOnly: true },
  { href: "/admin/alerts", label: "Alerts" },
  { href: "/admin/faces", label: "Face reviews" },
  { href: "/admin/settings", label: "Settings", adminOnly: true },
];

const KIOSKS = [
  { href: "/kiosk", label: "Kiosk: QR screen", external: true },
  { href: "/kiosk/face", label: "Kiosk: no phone", external: true },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { staff } = await requireStaff();
  return (
    <div className="flex min-h-dvh flex-col bg-zinc-50 lg:flex-row dark:bg-zinc-950">
      <aside className="bg-bookpattern flex print:hidden flex-col gap-4 px-4 py-4 text-white lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:shrink-0 lg:gap-7 lg:overflow-y-auto lg:px-4 lg:py-7">
        <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-stretch">
          <Logo width={150} className="lg:self-start" />
          <p className="text-xs font-semibold tracking-widest text-blue-200 uppercase lg:px-1">Attendance</p>
        </div>
        <AdminNav items={NAV.filter((n) => !n.adminOnly || isAdminRole(staff.role))} />
        <div>
          <p className="mb-1 hidden px-1 text-xs font-semibold tracking-widest text-blue-300 uppercase lg:block">Front desk</p>
          <AdminNav items={KIOSKS} />
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-white/15 pt-3 text-sm lg:mt-auto lg:flex-col lg:items-stretch lg:pt-4">
          <span className="text-blue-100">
            <span className="font-semibold text-white">{staff.name}</span>
            <span className="ml-1 text-blue-300">({ROLE_LABEL[staff.role]})</span>
          </span>
          <ThemeToggle className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-white/25 px-3 text-white transition hover:bg-white/10 lg:w-full" />
          <Link
            href="/admin/account"
            className="flex min-h-11 items-center justify-center rounded-xl px-3.5 font-semibold text-blue-100 underline transition hover:bg-white/10 lg:w-full"
          >
            My account
          </Link>
          <form action={signOut}>
            <button className="min-h-11 rounded-xl border-[1.5px] border-white/25 px-3.5 font-semibold text-white transition hover:bg-white/10 lg:w-full">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 lg:px-8 lg:py-8 print:p-0">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
