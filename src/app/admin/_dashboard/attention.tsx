import Link from "next/link";
import { ui } from "@/components/ui";

export type AttentionItem = { key: string; count: number; text: string; href: string; action: string; tone: "red" | "amber" | "blue" };

const TONE = {
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
};

/** Phase 2: everything waiting on someone, most urgent first, in one place. */
export function Attention({ items }: { items: AttentionItem[] }) {
  const shown = items.filter((i) => i.count > 0);
  return (
    <section className={ui.card} aria-labelledby="attention-h">
      <h2 id="attention-h" className={`${ui.h2} mb-3`}>Needs attention</h2>
      {shown.length === 0 ? (
        <div className="flex items-center gap-4 py-2">
          <span className="stamp font-display inline-block rounded-lg border-[3px] border-amber-500 px-3 py-1 text-xl font-extrabold tracking-wider text-amber-600 uppercase">
            All clear ✓
          </span>
          <span className={ui.muted}>Nothing is waiting on you.</span>
        </div>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {shown.map((i) => (
            <li key={i.key} className="flex items-center gap-3 py-2.5">
              <span className={`font-display flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-sm font-extrabold tabular-nums ${TONE[i.tone]}`}>
                {i.count}
              </span>
              <span className="flex-1 text-sm text-zinc-800 dark:text-zinc-200">{i.text}</span>
              <Link href={i.href} className="shrink-0 text-sm font-semibold text-blue-700 underline dark:text-blue-300">
                {i.action} →
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
