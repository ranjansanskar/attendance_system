// Shared Tailwind class strings so screens look consistent.
// Colours: blue-900 = Ink Navy, blue-600 = Book Blue, amber-500 = Saffron, green = Ledger, red = Crimson (see globals.css).
export const ui = {
  input:
    "w-full rounded-xl border-[1.5px] border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-600/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100",
  label: "mb-1.5 block text-sm font-semibold text-zinc-800 dark:text-zinc-300",
  button:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-400",
  // Saffron call-to-action. Navy text: white on saffron is too faint to read.
  buttonAccent:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-blue-900 transition hover:bg-amber-400 disabled:opacity-50",
  buttonSecondary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-200 dark:hover:bg-zinc-800",
  buttonDanger:
    "inline-flex items-center justify-center rounded-xl border-[1.5px] border-red-200 px-3 py-1.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950",
  card: "rounded-2xl bg-white p-5 shadow-[0_0_0_1px_rgb(15_42_92/0.08),0_1px_2px_rgb(15_42_92/0.04)] dark:bg-zinc-900 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]",
  h1: "font-display text-2xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100",
  h2: "font-display text-lg font-bold text-zinc-900 dark:text-zinc-100",
  muted: "text-sm text-zinc-500 dark:text-zinc-400",
  table: "w-full text-left text-sm",
  th: "border-b border-zinc-200 px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400",
  td: "border-b border-zinc-100 px-3 py-2.5 text-zinc-800 dark:border-zinc-800 dark:text-zinc-200",
  error: "rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:bg-red-950 dark:text-red-300",
  success: "rounded-xl bg-green-100 px-3.5 py-2.5 text-sm text-green-700 dark:bg-green-950 dark:text-green-300",
};

// Status pills. Each has a word and a symbol, so they never rely on colour alone.
export const statusChip = {
  present: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  late: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  absent: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
} as const;
export const statusSymbol = { present: "✓", late: "◷", absent: "✕" } as const;
export const statusLabel = { present: "Present", late: "Late", absent: "Absent" } as const;
export const chipBase = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold";

// WhatsApp absent-alert status (alerts.status). Shared by the Alerts and Attendance pages.
export type AlertStatus = "queued" | "sending" | "sent" | "delivered" | "read" | "failed" | "skipped";
export const alertChip: Record<AlertStatus, string> = {
  queued: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  sending: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  sent: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  delivered: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  read: "bg-green-200 text-green-900 dark:bg-green-900 dark:text-green-100",
  failed: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  skipped: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
};
export const alertLabel: Record<AlertStatus, string> = {
  queued: "Waiting",
  sending: "Sending",
  sent: "Sent ✓",
  delivered: "Delivered ✓✓",
  read: "Read ✓✓",
  failed: "Failed",
  skipped: "Not sent",
};

export type ActionState = { error?: string; ok?: string } | undefined;
