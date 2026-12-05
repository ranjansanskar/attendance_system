/** Phase 10: a friendly screen instead of an empty table on Sundays and holidays. */
export function EmptyDay({ kind, note }: { kind: "holiday" | "sunday" | "none"; note?: string | null }) {
  const { icon, title, text } =
    kind === "holiday"
      ? { icon: "🎉", title: "Holiday today", text: note ? note : "All classes are off. Enjoy the day!" }
      : kind === "sunday"
        ? { icon: "☀️", title: "No classes this Sunday", text: "Nothing is scheduled today. See you tomorrow!" }
        : { icon: "📚", title: "No classes today", text: "Nothing is scheduled for today." };
  return (
    <div className="bg-sunrise flex flex-col items-center rounded-2xl px-6 py-10 text-center">
      <span className="text-5xl" aria-hidden="true">{icon}</span>
      <p className="font-display mt-3 text-2xl font-extrabold text-zinc-900 dark:text-zinc-100">{title}</p>
      <p className="mt-1 max-w-sm text-zinc-600 dark:text-zinc-300">{text}</p>
    </div>
  );
}
