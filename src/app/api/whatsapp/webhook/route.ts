import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeEqual } from "@/lib/crypto";

export const dynamic = "force-dynamic";

/**
 * Webhook for WhatsApp message status updates (delivered / read / failed).
 * Supports both YCloud (`YCloud-Signature`) and direct Meta (`x-hub-signature-256`).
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

/** Applies a delivery update to absent alerts and to other notifications (never moving backwards). */
async function applyStatus(ids: string[], status: string, error?: string) {
  const db = createAdminClient();
  for (const table of ["alerts", "notifications"] as const) {
    if (status === "delivered" || status === "read") {
      await db
        .from(table)
        .update({ status })
        .in("wa_message_id", ids)
        .in("status", status === "read" ? ["sent", "delivered"] : ["sent"]);
    } else if (status === "failed") {
      await db.from(table).update({ status: "failed", attempts: 3, error: error || "Delivery failed" }).in("wa_message_id", ids);
    }
  }
}

type StatusUpdate = { id: string; status: string; errors?: { title?: string; message?: string; code?: number }[] };

type YCloudEvent = {
  type?: string;
  whatsappMessage?: {
    id?: string;
    wamid?: string;
    status?: string;
    errorCode?: string | number;
    errorMessage?: string;
    whatsappApiError?: { title?: string; message?: string; code?: number };
  };
};

async function handleYCloud(raw: string, sigHeader: string) {
  const secret = process.env.YCLOUD_WEBHOOK_SECRET?.trim();
  if (!secret) return new Response("Not configured", { status: 503 });

  const parts = Object.fromEntries(sigHeader.split(",").map((p) => p.trim().split("=", 2)));
  const timestamp = parts.t;
  const sig = parts.s;
  if (!timestamp || !sig) return new Response("Bad signature", { status: 401 });

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return new Response("Stale signature", { status: 401 });
  }

  const expected = createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex");
  if (!safeEqual(sig, expected)) return new Response("Bad signature", { status: 401 });

  let event: YCloudEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const m = event.type === "whatsapp.message.updated" ? event.whatsappMessage : undefined;
  const ids = [m?.wamid, m?.id].filter((v): v is string => !!v);
  if (m && ids.length && m.status) {
    const code = m.errorCode ?? m.whatsappApiError?.code;
    const error =
      [m.whatsappApiError?.title, m.errorMessage || m.whatsappApiError?.message, code && `code ${code}`].filter(Boolean).join(" – ") ||
      undefined;
    await applyStatus(ids, m.status, error);
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const raw = await request.text();
  const ycloudSig = request.headers.get("ycloud-signature");
  if (ycloudSig) return handleYCloud(raw, ycloudSig);

  const appSecret = process.env.WHATSAPP_APP_SECRET;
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
  for (const s of statuses) {
    const err = s.errors?.[0];
    await applyStatus([s.id], s.status, [err?.title, err?.message, err?.code && `code ${err.code}`].filter(Boolean).join(" – ") || undefined);
  }
  // Always 200 quickly, or Meta retries.
  return NextResponse.json({ ok: true });
}
