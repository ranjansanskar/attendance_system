import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { whatsappConfig } from "@/lib/whatsapp";
import { formatClockIST, nowIST } from "@/lib/time";
import { ui } from "@/components/ui";
import { retryAlert } from "./actions";
import { RunNowForm, TestMessageForm, WhatsappSettingsForm } from "./forms";

export const metadata = { title: "Alerts" };
export const dynamic = "force-dynamic";

type Alert = {
  id: string;
  status: "queued" | "sending" | "sent" | "delivered" | "read" | "failed" | "skipped";
  to_phone: string;
  error: string | null;
  attempts: number;
  created_at: string;
  sent_at: string | null;
  students: { id: string; name: string; roll_no: string };
  attendance: { batch_sessions: { session_date: string; batches: { name: string } } } | null;
};

const STYLE: Record<Alert["status"], string> = {
  queued: "bg-zinc-100 text-zinc-700",
  sending: "bg-blue-100 text-blue-800",
  sent: "bg-green-100 text-green-800",
  delivered: "bg-green-100 text-green-800",
  read: "bg-green-200 text-green-900",
  failed: "bg-red-100 text-red-800",
  skipped: "bg-amber-100 text-amber-800",
};
const LABEL: Record<Alert["status"], string> = {
  queued: "Waiting",
  sending: "Sending",
  sent: "Sent ✓",
  delivered: "Delivered ✓✓",
  read: "Read ✓✓",
  failed: "Failed",
  skipped: "Not sent",
};

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { days = "7" } = await searchParams;
  const { staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const db = createAdminClient();
  const cfg = whatsappConfig();
  const since = new Date(Date.parse(nowIST().date) - (Number(days) || 7) * 86_400_000).toISOString();

  const [{ data: settings }, { data }, { data: lastSession }] = await Promise.all([
    db.from("app_settings").select("whatsapp_enabled, contact_phone").eq("id", 1).single(),
    db
      .from("alerts")
      .select(
        "id, status, to_phone, error, attempts, created_at, sent_at, students(id, name, roll_no), attendance(batch_sessions(session_date, batches(name)))",
      )
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(300),
    db.from("batch_sessions").select("alerts_sent_at").not("alerts_sent_at", "is", null).order("alerts_sent_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const alerts = (data ?? []) as unknown as Alert[];
  const counts = alerts.reduce<Record<string, number>>((c, a) => ((c[a.status] = (c[a.status] ?? 0) + 1), c), {});

  return (
    <div className="space-y-6">
      <h1 className={ui.h1}>WhatsApp absent alerts</h1>

      {isAdmin && (
        <section className={`${ui.card} space-y-5`}>
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <Status ok={cfg.configured} label={cfg.configured ? "WhatsApp connected (keys set)" : "WhatsApp keys not set in Vercel"} />
            <Status ok={!!settings?.whatsapp_enabled} label={settings?.whatsapp_enabled ? "Alerts are ON" : "Alerts are OFF"} />
            <Status
              ok={!!lastSession}
              label={
                lastSession
                  ? `Absent job last ran for a class at ${formatClockIST(lastSession.alerts_sent_at)}`
                  : "Absent job hasn't run yet"
              }
            />
          </div>
          <WhatsappSettingsForm enabled={!!settings?.whatsapp_enabled} contact={settings?.contact_phone ?? null} />
          <div className="grid gap-5 border-t border-zinc-200 pt-4 sm:grid-cols-2 dark:border-zinc-800">
            <TestMessageForm />
            <div className="space-y-2">
              <p className={ui.label}>Scheduled job</p>
              <p className={ui.muted}>
                Runs every 5 minutes: marks students absent once a batch&apos;s absent cutoff passes, sends alerts, and
                deletes selfies older than 30 days.
              </p>
              <RunNowForm />
            </div>
          </div>
        </section>
      )}

      <section className={ui.card}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className={ui.h2}>Log</h2>
          <span className={ui.muted}>
            {Object.entries(counts)
              .map(([k, v]) => `${LABEL[k as Alert["status"]]} ${v}`)
              .join(" · ") || "No alerts"}
          </span>
          <span className="ml-auto flex gap-2 text-sm">
            {["1", "7", "30"].map((d) => (
              <Link key={d} href={`/admin/alerts?days=${d}`} className={d === days ? "font-semibold underline" : "underline"}>
                {d === "1" ? "Today" : `${d} days`}
              </Link>
            ))}
          </span>
        </div>
        {alerts.length === 0 ? (
          <p className={ui.muted}>No alerts in this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th}>Date</th>
                  <th className={ui.th}>Student</th>
                  <th className={ui.th}>Batch</th>
                  <th className={ui.th}>To</th>
                  <th className={ui.th}>Status</th>
                  <th className={ui.th}></th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td className={ui.td}>
                      {a.attendance?.batch_sessions.session_date ?? a.created_at.slice(0, 10)}
                      {a.sent_at && <span className={`${ui.muted} block`}>{formatClockIST(a.sent_at)}</span>}
                    </td>
                    <td className={ui.td}>
                      <Link href={`/admin/students/${a.students.id}`} className="underline">{a.students.name}</Link>
                    </td>
                    <td className={ui.td}>{a.attendance?.batch_sessions.batches.name ?? "—"}</td>
                    <td className={ui.td}>{a.to_phone}</td>
                    <td className={ui.td}>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${STYLE[a.status]}`}>{LABEL[a.status]}</span>
                      {a.error && <span className="mt-1 block max-w-xs text-xs text-zinc-500">{a.error}</span>}
                    </td>
                    <td className={ui.td}>
                      {isAdmin && (a.status === "failed" || a.status === "skipped") && (
                        <form action={retryAlert.bind(null, a.id)}>
                          <button className="text-sm underline">Retry</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <p className={`rounded-lg px-3 py-2 ${ok ? "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"}`}>
      {ok ? "✓" : "!"} {label}
    </p>
  );
}
