import Link from "next/link";
import { requireStudent } from "@/lib/student-session";
import { ui } from "@/components/ui";
import { ChangePinForm } from "./change-pin-form";

export const metadata = { title: "Change PIN" };
export const dynamic = "force-dynamic";

export default async function ChangePinPage() {
  await requireStudent();
  return (
    <main className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/s"
          aria-label="Back"
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-zinc-900 shadow-[0_0_0_1px_rgb(15_42_92/0.1)] dark:bg-zinc-900 dark:text-zinc-100"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className={ui.h2}>Change PIN</h1>
        <span className="w-11" />
      </div>
      <section className={`${ui.card} p-6`}>
        <p className={`${ui.muted} mb-5`}>
          Choose a PIN only you know. You&apos;ll use it the next time you log in.
        </p>
        <ChangePinForm />
      </section>
    </main>
  );
}
