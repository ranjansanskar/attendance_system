import type { DueStatus } from "@/lib/fees";

// Fee status pills: a word on each, so they never rely on colour alone.
export const FEE_CHIP: Record<DueStatus, string> = {
  overdue: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  due_soon: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  upcoming: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  partial: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  paid: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  waived: "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};
export const FEE_LABEL: Record<DueStatus, string> = {
  overdue: "✕ Overdue",
  due_soon: "◷ Due soon",
  upcoming: "Upcoming",
  partial: "Part paid",
  paid: "✓ Paid",
  waived: "Waived",
};
export const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", cheque: "Cheque", other: "Other" };
