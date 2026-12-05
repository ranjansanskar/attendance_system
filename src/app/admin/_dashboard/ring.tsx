/** A progress ring: how many of the batch have checked in. Text in the middle, so it never relies on colour alone. */
export function Ring({ value, total, size = 88 }: { value: number; total: number; size?: number }) {
  const r = 15.5;
  const c = 2 * Math.PI * r;
  const pct = total ? Math.min(1, value / total) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${value} of ${total} checked in`}>
      <svg viewBox="0 0 36 36" className="size-full -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="rgb(255 255 255 / 0.15)" strokeWidth="3.5" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke="#4ade80"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${pct * c} ${c}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display text-xl font-extrabold tabular-nums">{value}</span>
        <span className="text-[11px] text-blue-200">of {total}</span>
      </span>
    </div>
  );
}
