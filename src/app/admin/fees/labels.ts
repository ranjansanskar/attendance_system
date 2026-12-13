import type { DueStatus } from "@/lib/fees";
import type { CaseFlag } from "@/lib/fee-report";

// Fee status pills: a word on each, so they never rely on colour alone.
export const FEE_CHIP: Record<DueStatus, string> = {
  overdue: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  due_soon: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  upcoming: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  cheque: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  paid: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  waived: "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};
export const FEE_LABEL: Record<DueStatus, string> = {
  overdue: "✕ Overdue",
  due_soon: "◷ Due soon",
  upcoming: "Upcoming",
  cheque: "Cheque pending",
  paid: "✓ Paid",
  waived: "Waived",
};

export const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "NEFT / IMPS / bank", cheque: "Cheque", card: "Card", other: "Other" };
export const ACCOUNT_KIND_LABEL: Record<string, string> = { bank: "Bank account", upi: "UPI", cash: "Cash", other: "Other" };

export const NOTE_KIND_LABEL: Record<string, string> = {
  call: "📞 Call",
  whatsapp: "💬 WhatsApp",
  in_person: "🧑 In person",
  reminder: "🔔 Reminder",
  payment: "₹ Payment",
  system: "•",
};
export const OUTCOME_LABEL: Record<string, string> = {
  promised: "Promised to pay",
  more_time: "Asked for more time",
  not_reachable: "Not reachable",
  dispute: "Disputes the fee",
  paid: "Paid",
  other: "Other",
};

export const FLAG_CHIP: Record<CaseFlag, string> = {
  broken: "bg-red-600 text-white",
  due: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  new: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  waiting: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  closed: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
};
export const FLAG_LABEL: Record<CaseFlag, string> = {
  broken: "✕ Promise broken",
  due: "◷ Follow up today",
  new: "New — not called yet",
  waiting: "Waiting",
  closed: "✓ Closed",
};
export const CLOSED_LABEL: Record<string, string> = { paid: "Fees received", waived: "Waived", left: "Student left", manual: "Closed by hand" };
