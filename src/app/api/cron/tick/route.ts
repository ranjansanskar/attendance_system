import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeEqual } from "@/lib/crypto";
import { runTick } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called every 5 minutes by Supabase (pg_cron + pg_net, see migration 0005) with
 * `Authorization: Bearer <CRON_SECRET>`. Marks absentees, queues + sends WhatsApp alerts,
 * and once a day deletes old selfies.
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 20 || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runTick(createAdminClient());
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("cron tick failed", e);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

export const POST = handle;
export const GET = handle;
