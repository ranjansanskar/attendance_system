import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ui } from "@/components/ui";
import { FaceEnroll } from "@/components/face/face-enroll";
import { deleteFaceData } from "../../face-actions";
import { getFaceSettings, parseVector } from "@/lib/face";

export const metadata = { title: "Register face" };

export default async function FacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const db = createAdminClient();

  const [{ data: student }, { data: faces }] = await Promise.all([
    db.from("students").select("id, name, roll_no, consent_at").eq("id", id).maybeSingle(),
    db
      .from("face_embeddings")
      .select("id, source, photo_path, created_at, embedding")
      .eq("student_id", id)
      .order("created_at"),
  ]);
  if (!student) notFound();
  const { threshold } = await getFaceSettings(db);

  const enrolled = (faces ?? []).filter((f) => f.source === "enrollment");
  const learned = (faces ?? []).length - enrolled.length;
  const paths = enrolled.map((f) => f.photo_path).filter((p): p is string => !!p);
  const { data: signed } = paths.length
    ? await db.storage.from("faces").createSignedUrls(paths, 600)
    : { data: [] as { signedUrl: string }[] };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/admin/students/${id}`} className={ui.muted}>← {student.name}</Link>
        <h1 className={ui.h1}>Register face · {student.name} <span className={ui.muted}>#{student.roll_no}</span></h1>
      </div>

      {!student.consent_at && (
        <p className={ui.error}>
          No signed consent form is recorded for this student. Collect the form and tick “consent received” on the
          student&apos;s page before registering their face.
        </p>
      )}

      {student.consent_at && (
        <section className={ui.card}>
          <FaceEnroll
            studentId={id}
            initialCount={enrolled.length}
            enrolled={(faces ?? []).map((f) => parseVector(f.embedding))}
            threshold={threshold}
          />
        </section>
      )}

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Saved photos ({enrolled.length})</h2>
        {enrolled.length === 0 ? (
          <p className={ui.muted}>None yet.</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {(signed ?? []).map((s, i) =>
              s.signedUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={s.signedUrl} alt={`Face photo ${i + 1}`} className="h-28 w-28 rounded-lg object-cover" />
              ) : null,
            )}
          </div>
        )}
        {learned > 0 && (
          <p className={`${ui.muted} mt-3`}>
            Plus {learned} face sample{learned === 1 ? "" : "s"} learned automatically from confident check-ins.
          </p>
        )}
        {(faces ?? []).length > 0 && (
          <form action={deleteFaceData.bind(null, id)} className="mt-4">
            <button className={ui.buttonDanger}>Delete all face data for this student</button>
          </form>
        )}
      </section>
    </div>
  );
}
