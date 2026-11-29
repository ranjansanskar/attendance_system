import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeEqual } from "@/lib/crypto";

export const dynamic = "force-dynamic";

/**
 * Meta webhook for message status updates (delivered / read / failed).
 * Optional: alerts work without it; it only makes the Alerts page show delivery and read ticks.
 */

// Meta's one-time verification when the webhook URL is saved in the app dashboard.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const verify = process.env.WHATSAPP_VERIFY_TOKEN;
  if (
    verify &&
    url.searchParams.get("hub.mode") === "subscribe" &&
    safeEqual(url.searchParams.get("hub.verify_token") ?? "", verify)
  ) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

type StatusUpdate = { id: string; status: string; errors?: { title?: string; message?: string; code?: number }[] };

export async function POST(request: Request) {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  const raw = await request.text();
  if (!appSecret) return new Response("Not configured", { status: 503 });

  const expected = "sha256=" + createHmac("sha256", appSecret).update(raw).digest("hex");
  if (!safeEqual(request.headers.get("x-hub-signature-256") ?? "", expected)) {
    return new Response("Bad signature", { status: 401 });
  }

  let body: { entry?: { changes?: { value?: { statuses?: StatusUpdate[] } }[] }[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const statuses = (body.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((c) => c.value?.statuses ?? []));
  if (statuses.length) {
    const db = createAdminClient();
    for (const s of statuses) {
      if (s.status === "delivered" || s.status === "read") {
        // Never move backwards (a late "delivered" after "read").
        await db
          .from("alerts")
          .update({ status: s.status })
          .eq("wa_message_id", s.id)
          .in("status", s.status === "read" ? ["sent", "delivered"] : ["sent"]);
      } else if (s.status === "failed") {
        const err = s.errors?.[0];
        await db
          .from("alerts")
          .update({ status: "failed", attempts: 3, error: [err?.title, err?.message, err?.code && `code ${err.code}`].filter(Boolean).join(" – ") || "Delivery failed" })
          .eq("wa_message_id", s.id);
      }
    }
  }
  // Always 200 quickly, or Meta retries.
  return NextResponse.json({ ok: true });
}
