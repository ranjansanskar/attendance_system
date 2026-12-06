"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Logo } from "@/components/logo";

/** Matches QR_WINDOW_MS in lib/qr.ts (server-only, so it cannot be imported here). */
const QR_SECONDS = 15;

type Feed = {
  /** null: opened with a teacher's login and none of their batches is open, so no code. */
  url: string | null;
  onlyMine?: boolean;
  expiresAt: number;
  serverNow: number;
  selectedBatchId: string | null;
  openNow: { id: string; name: string; start_time: string; end_time: string; checkedIn: number; total: number; guests: number }[];
  recent: { id: string; name: string; roll_no: string; status: string; checked_in_at: string; batch: string; guest: boolean }[];
};

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function hhmm(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

/**
 * Full-screen rotating QR. Fetches a new code exactly when the current one expires (every 15 s),
 * so the kiosk makes ~4 requests a minute.
 *
 * Each open batch has its own code. When batches overlap, students tap their batch and the code switches
 * to it at once; the choice stays until someone taps another batch or that batch closes.
 */
export function KioskQr() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [qrSvg, setQrSvg] = useState("");
  const [error, setError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const offset = useRef(0); // server clock − local clock
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const chosen = useRef<string | null>(null); // batch tapped on screen
  const requestNo = useRef(0); // drops a slow response that a newer request has replaced

  const load = useCallback(async () => {
    clearTimeout(timer.current);
    const mine = ++requestNo.current;
    try {
      const q = chosen.current ? `?batch=${encodeURIComponent(chosen.current)}` : "";
      const res = await fetch(`/api/kiosk/qr${q}`, { cache: "no-store" });
      if (mine !== requestNo.current) return;
      if (res.status === 401 || res.status === 403) {
        setError("Logged out. Log in again as staff to show the QR code.");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Feed;
      const svg = data.url ? await QRCode.toString(data.url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : "";
      if (mine !== requestNo.current) return;
      offset.current = data.serverNow - Date.now();
      setFeed(data);
      setQrSvg(svg);
      setError("");
      const wait = Math.max(500, data.expiresAt - (Date.now() + offset.current) + 300);
      timer.current = setTimeout(load, wait);
    } catch {
      if (mine !== requestNo.current) return;
      setError("No internet connection. Retrying…");
      timer.current = setTimeout(load, 3000);
    }
  }, []);

  useEffect(() => {
    // /kiosk?batch=… (the dashboard's "Open kiosk QR") starts on that batch's code.
    chosen.current = new URLSearchParams(window.location.search).get("batch");
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  const pick = (id: string) => {
    if (id === feed?.selectedBatchId) return;
    chosen.current = id;
    setQrSvg(""); // never leave the previous batch's code on screen while the new one loads
    load();
  };

  useEffect(() => {
    const id = setInterval(() => {
      if (feed) setSecondsLeft(Math.max(0, Math.ceil((feed.expiresAt - (Date.now() + offset.current)) / 1000)));
    }, 250);
    return () => clearInterval(id);
  }, [feed]);

  // Keep the screen awake where supported.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const request = () =>
      navigator.wakeLock
        ?.request("screen")
        .then((l) => (lock = l))
        .catch(() => {});
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, []);

  const ring = 2 * Math.PI * 47; // circumference of the countdown ring (r = 47 in a 100×100 box)
  const progress = Math.min(1, secondsLeft / QR_SECONDS);
  const open = feed?.openNow ?? [];
  const selected = open.find((b) => b.id === feed?.selectedBatchId) ?? null;
  const several = open.length > 1;

  return (
    <main className="bg-chalkboard relative flex min-h-dvh flex-col overflow-hidden text-white lg:flex-row">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none">
        <span className="font-chalk absolute bottom-16 left-10 -rotate-3 text-4xl text-white/10">Assets = Liabilities + Capital</span>
        <span className="font-chalk absolute top-8 right-28 rotate-3 text-4xl text-white/[0.08]">Dr = Cr</span>
        <span className="font-chalk absolute right-16 bottom-10 text-3xl text-amber-500/20">x̄ = Σx / n</span>
      </div>

      <section className="relative flex flex-col gap-6 p-6 lg:w-96 lg:p-10">
        <Logo width={200} className="self-start" />
        {open.length === 0 && (
          <div>
            <p className="text-sm font-semibold tracking-[0.12em] text-amber-300 uppercase">Check-in</p>
            <p className="font-display mt-2 text-3xl leading-tight font-extrabold">
              {feed?.onlyMine ? "None of your batches is open right now" : "No batch is open right now"}
            </p>
            {feed?.onlyMine && <p className="mt-2 text-blue-100">This screen is open with your teacher login, so it shows your batches only.</p>}
          </div>
        )}

        {open.length === 1 && (
          <div className="space-y-5">
            <div>
              <p className="text-sm font-semibold tracking-[0.12em] text-amber-300 uppercase">Now checking in</p>
              <p className="font-display mt-2 text-4xl leading-tight font-extrabold tracking-tight">{open[0].name}</p>
              <p className="mt-1 text-lg text-blue-100">
                {hhmm(open[0].start_time)} – {hhmm(open[0].end_time)}
              </p>
            </div>
            <Progress checkedIn={open[0].checkedIn} total={open[0].total} />
          </div>
        )}

        {several && (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-semibold tracking-[0.12em] text-amber-300 uppercase">{open.length} batches now</p>
              <p className="font-display mt-1 text-2xl font-extrabold">Tap your batch</p>
            </div>
            <ul className="space-y-2">
              {open.map((b) => {
                const on = b.id === selected?.id;
                return (
                  <li key={b.id}>
                    <button
                      onClick={() => pick(b.id)}
                      aria-pressed={on}
                      className={`w-full rounded-2xl px-4 py-3.5 text-left transition ${
                        on
                          ? "bg-amber-500 text-blue-950 shadow-[0_10px_24px_-10px_rgb(250_141_3/0.7)]"
                          : "border border-white/15 bg-white/[0.06] text-white hover:bg-white/10"
                      }`}
                    >
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="font-display block truncate text-xl leading-tight font-extrabold">{b.name}</span>
                          <span className={`block text-sm ${on ? "text-blue-950/80" : "text-blue-100"}`}>
                            {hhmm(b.start_time)} – {hhmm(b.end_time)}
                          </span>
                        </span>
                        {on && <span className="shrink-0 text-xs font-semibold text-blue-950/80">QR showing</span>}
                      </span>
                      <span className={`mt-2.5 block h-1.5 overflow-hidden rounded-full ${on ? "bg-blue-950/20" : "bg-white/15"}`}>
                        <span
                          className={`block h-full rounded-full ${on ? "bg-blue-950" : "bg-green-400"}`}
                          style={{ width: `${b.total ? Math.min(100, (b.checkedIn / b.total) * 100) : 0}%` }}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <div className="mt-auto hidden flex-col gap-2 text-sm lg:flex">
          <button
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
            className="min-h-11 rounded-xl border-[1.5px] border-white/25 px-4 font-semibold transition hover:bg-white/10"
          >
            Full screen
          </button>
        </div>
      </section>

      <section className="relative flex flex-1 flex-col items-center justify-center gap-6 p-6">
        <div
          aria-hidden="true"
          className="absolute h-[640px] w-[640px] max-w-[140vw] rounded-full bg-[radial-gradient(circle,rgb(250_141_3/0.22)_0%,rgb(250_141_3/0.06)_45%,rgb(250_141_3/0)_70%)]"
        />
        {several && selected && (
          <p className="relative rounded-full bg-amber-500 px-5 py-2 text-lg font-bold text-blue-950" aria-live="polite">
            QR for {selected.name}
          </p>
        )}
        <div className="relative aspect-square w-full max-w-[min(66vh,500px)]">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="50" cy="50" r="47" fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="1.6" />
            <circle
              cx="50"
              cy="50"
              r="47"
              fill="none"
              stroke="#fa8d03"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray={ring}
              strokeDashoffset={ring * (1 - progress)}
              className="transition-[stroke-dashoffset] duration-300 ease-linear"
            />
          </svg>
          <div className="absolute inset-[9%] rounded-3xl bg-white p-[5%] text-blue-950 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.6)]">
            {qrSvg ? (
              <div
                role="img"
                aria-label={`Check-in QR code${selected ? ` for ${selected.name}` : ""}. It changes every 15 seconds.`}
                className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            ) : feed && !feed.url ? (
              <div className="flex h-full items-center justify-center p-4 text-center text-lg font-semibold text-zinc-500">
                The QR appears when one of your batches opens (15 min before class).
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-zinc-500">Loading…</div>
            )}
            {error && (
              <div className="absolute inset-0 flex items-center justify-center rounded-3xl bg-white/95 p-6 text-center text-lg font-semibold text-red-700">
                {error}
              </div>
            )}
          </div>
        </div>
        <div className="relative text-center">
          <p className="font-display text-2xl font-extrabold sm:text-3xl">Scan with the Attendance app</p>
          <p className="mt-2 text-lg text-blue-100">
            New code in <span className="font-bold text-amber-300 tabular-nums">{secondsLeft}s</span> · photos of this
            code won&apos;t work
          </p>
        </div>
      </section>

      <aside className="relative flex flex-col gap-3 p-6 lg:w-96 lg:p-10">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-[0.12em] text-amber-300 uppercase">Just checked in</h2>
          <span className="flex items-center gap-2 text-sm text-blue-100">
            <span className="h-2 w-2 rounded-full bg-green-400" aria-hidden="true" />
            Live
          </span>
        </div>
        {feed?.recent.length ? (
          <ul className="space-y-2">
            {feed.recent.map((r, i) => (
              <li
                key={r.id}
                className={`flex items-center gap-3 rounded-2xl border border-white/10 px-3.5 py-3 ${i === 0 ? "bg-green-400/15" : "bg-white/5"}`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-900">
                  {initials(r.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.name}</span>
                  <span className="block text-sm text-blue-100">{clock(r.checked_in_at)}</span>
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold text-blue-950 ${r.guest ? "bg-blue-200" : r.status === "late" ? "bg-amber-500" : "bg-green-400"}`}
                >
                  {r.guest ? "Guest" : r.status === "late" ? "◷ Late" : "✓ Present"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-blue-100">No check-ins yet today.</p>
        )}
        <a
          href="/kiosk/face"
          className="mt-auto flex min-h-14 items-center justify-center gap-2.5 rounded-2xl bg-amber-500 px-4 text-lg font-bold text-blue-900 transition hover:bg-amber-400"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" />
            <circle cx="12" cy="11" r="3" />
            <path d="M8 17c1-1.6 2.4-2.4 4-2.4s3 .8 4 2.4" />
          </svg>
          No phone? Check in with your face
        </a>
      </aside>
    </main>
  );
}

/** Just a bar: how far check-in has got, without showing numbers on the kiosk screen. */
function Progress({ checkedIn, total }: { checkedIn: number; total: number }) {
  const pct = total ? Math.min(100, (checkedIn / total) * 100) : 0;
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-5">
      <p className="text-sm font-semibold text-blue-100">Check-in progress</p>
      <span
        className="mt-3 block h-3 overflow-hidden rounded-full bg-white/15"
        role="progressbar"
        aria-label="Check-in progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <span className="block h-full rounded-full bg-green-400 transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
