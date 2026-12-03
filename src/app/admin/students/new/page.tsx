import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { ui } from "@/components/ui";
import { StudentForm } from "../student-form";
import { createStudent } from "../actions";

export default async function NewStudentPage() {
  const { supabase } = await requireAdmin();
  const { data: batches } = await supabase.from("batches").select("id, name").eq("active", true).order("name");
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/students" className={ui.muted}>← Students</Link>
        <h1 className={ui.h1}>Add student</h1>
      </div>
      <p className={ui.muted}>
        The student&apos;s app PIN will be the <b>first 6 digits of the parent&apos;s mobile number</b> (without +91),
        e.g. 98765 43210 → <span className="font-mono">987654</span>. You can reset it to a random PIN later from the
        student&apos;s page.
      </p>
      <section className={ui.card}>
        <StudentForm action={createStudent} batches={batches ?? []} submitLabel="Add student" />
      </section>
    </div>
  );
}
