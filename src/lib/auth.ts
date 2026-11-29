import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type StaffRole = "admin" | "teacher" | "kiosk";

// cache(): the layout and the page both check the login; this makes it one lookup per request, not two.
const currentAccount = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, staff: null };
  const { data: staff } = await supabase
    .from("staff")
    .select("id, name, role")
    .eq("id", user.id)
    .maybeSingle<{ id: string; name: string; role: StaffRole }>();
  return { supabase, user, staff };
});

/**
 * Ensures the visitor is a logged-in admin or teacher; redirects otherwise.
 * Kiosk accounts are sent to the kiosk screen.
 */
export async function requireStaff() {
  const { supabase, user, staff } = await currentAccount();
  if (!user) redirect("/login");
  if (!staff) redirect("/login?error=not-staff");
  if (staff.role === "kiosk") redirect("/kiosk");
  return { supabase, user, staff: staff as { id: string; name: string; role: "admin" | "teacher" } };
}

/** Same as requireStaff, but only admins pass. Use at the top of every admin-only server action. */
export async function requireAdmin() {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "admin") redirect("/admin?error=admin-only");
  return ctx;
}

/** For kiosk pages: any staff account, including kiosk-only accounts. */
export async function requireKioskPage() {
  const { user, staff } = await currentAccount();
  if (!user) redirect("/login?next=/kiosk");
  if (!staff) redirect("/login?error=not-staff");
  return staff;
}

/** For kiosk API routes: returns the account or null (respond 401/403 yourself). */
export async function kioskAccount() {
  const { staff } = await currentAccount();
  return staff;
}
