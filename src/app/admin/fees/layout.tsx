import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadCases } from "@/lib/fee-report";
import { FeesTabs } from "./tabs";

/** Fees: admin, boss and director only. */
export default async function FeesLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const cases = await loadCases(createAdminClient(), { status: "open" }).catch(() => []);
  const due = cases.filter((c) => c.flag === "broken" || c.flag === "due" || c.flag === "new").length;
  return (
    <>
      <FeesTabs followupsDue={due} />
      {children}
    </>
  );
}
