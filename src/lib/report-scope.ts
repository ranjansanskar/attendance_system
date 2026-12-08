import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allowedBatchIds } from "@/lib/auth";
import { listCentres } from "@/lib/centre";

/**
 * Which batches a report covers, from ?centre= and ?batch=, limited to what this person may see.
 * `allowed` goes to buildReport: null = every batch (admin, no centre chosen).
 */
export async function reportFilters(db: SupabaseClient, sp: { batch?: string | null; centre?: string | null }) {
  const scope = await allowedBatchIds(); // null = admin
  const [{ data: rows }, centres] = await Promise.all([
    db.from("batches").select("id, name, active, centre_id, schedule").order("name"),
    listCentres(db),
  ]);
  const mine = ((rows ?? []) as { id: string; name: string; active: boolean; centre_id: string | null; schedule: { days: number[]; start_time: string; end_time: string }[] | null }[]).filter(
    (b) => !scope || scope.includes(b.id),
  );
  const myCentres = (centres ?? []).filter((c) => mine.some((b) => b.centre_id === c.id)).map((c) => ({ id: c.id, name: c.name }));
  const centre = sp.centre && myCentres.some((c) => c.id === sp.centre) ? sp.centre : null;
  const batches = centre ? mine.filter((b) => b.centre_id === centre) : mine;
  const batchId = batches.some((b) => b.id === sp.batch) ? sp.batch! : null;
  const allowed = centre || scope ? batches.map((b) => b.id) : null;
  return {
    scope,
    centres: myCentres,
    centre,
    centreName: myCentres.find((c) => c.id === centre)?.name ?? null,
    batches,
    batchId,
    batchName: batches.find((b) => b.id === batchId)?.name ?? null,
    allowed,
  };
}
