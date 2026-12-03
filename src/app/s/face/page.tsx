import Link from "next/link";
import { requireStudent } from "@/lib/student-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { countEnrolled, getFaceSettings } from "@/lib/face";
import { ui } from "@/components/ui";
import { RegisterFace } from "./register-face";

export const metadata = { title: "Register your face" };
export const dynamic = "force-dynamic";

export default async function RegisterFacePage() {
  const { student } = await requireStudent();
  const db = createAdminClient();
  const [{ mode }, enrolled, { data: last }] = await Promise.all([
    getFaceSettings(db),
    countEnrolled(db, student.id),
    db
      .from("face_requests")
      .select("status, note, created_at")
      .eq("student_id", student.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  let body: React.ReactNode;
  if (mode === "off") body = <p className={ui.muted}>Face check is turned off at the institute, so there&apos;s nothing to register.</p>;
  else if (enrolled > 0) body = <p className={ui.success}>✓ Your face is registered. Check-in uses it automatically.</p>;
  else if (last?.status === "pending")
    body = (
      <p className="rounded-xl bg-blue-100 px-3.5 py-2.5 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
        Your photos are waiting for a teacher to review them. Keep checking in as usual meanwhile.
      </p>
    );
  else
    body = (
      <div className="space-y-4">
        {last?.status === "rejected" && (
          <p className={ui.error}>
            Your last photos weren&apos;t approved{last.note ? `: ${last.note}` : "."} Please take them again.
          </p>
        )}
        <RegisterFace />
      </div>
    );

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
        <h1 className={ui.h2}>Register your face</h1>
        <span className="w-11" />
      </div>
      <section className={`${ui.card} p-6`}>{body}</section>
    </main>
  );
}
