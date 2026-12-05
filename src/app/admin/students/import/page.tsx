import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { ui } from "@/components/ui";
import { listCentres } from "@/lib/centre";
import { ImportWizard } from "./import-wizard";

export const metadata = { title: "Import students" };

export default async function ImportPage() {
  const { supabase } = await requireAdmin();
  const [{ data: batches }, centres] = await Promise.all([
    supabase.from("batches").select("id, name, centre_id").eq("active", true).order("name"),
    listCentres(supabase),
  ]);
  const centreName = new Map((centres ?? []).map((c) => [c.id, c.name]));
  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/students" className="text-sm underline">← Students</Link>
        <h1 className={`${ui.h1} mt-1`}>Import students</h1>
      </div>
      <ImportWizard
        batches={((batches ?? []) as { id: string; name: string; centre_id: string | null }[]).map((b) => ({
          id: b.id,
          name: b.name,
          centre: b.centre_id ? (centreName.get(b.centre_id) ?? null) : null,
        }))}
      />
    </div>
  );
}
