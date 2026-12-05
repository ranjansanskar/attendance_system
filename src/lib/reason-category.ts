/**
 * Groups free-text reasons ("fever", "school exam", "out of station") into a few common kinds for the
 * Reasons summary on the Reports page. Plain keyword matching, so it works in the browser too.
 */
export const REASON_GROUPS = [
  { key: "sick", label: "Sick", words: ["sick", "ill", "fever", "unwell", "cold", "cough", "doctor", "hospital", "health", "medical", "pain", "headache", "injur", "fractur", "accident", "hurt", "surgery", "operation", "vomit", "viral", "dengue", "typhoid", "bimar", "tabiyat", "tabiat"] },
  { key: "school", label: "School / exam", words: ["exam", "test", "school", "board", "practical", "pre-board", "preboard", "college", "olympiad", "assignment", "project"] },
  { key: "travel", label: "Travel", words: ["travel", "station", "outstation", "trip", "village", "gaon", "hometown", "home town", "tour", "vacation", "holiday", "going", "went", "out of town", "bahar"] },
  { key: "family", label: "Family / function", words: ["family", "function", "wedding", "marriage", "shaadi", "shadi", "festival", "puja", "pooja", "death", "funeral", "relative", "guest", "birthday", "ceremony"] },
  { key: "online", label: "Online class", words: ["online", "zoom", "google meet", "recorded"] },
  { key: "late", label: "Traffic / late", words: ["traffic", "late", "bus", "metro", "jam", "rain", "transport", "cab", "auto"] },
] as const;

export type ReasonGroup = (typeof REASON_GROUPS)[number]["key"] | "other";

export function reasonGroup(text: string): ReasonGroup {
  const t = text.toLowerCase();
  for (const g of REASON_GROUPS) if (g.words.some((w) => t.includes(w))) return g.key;
  return "other";
}

export const REASON_LABEL: Record<ReasonGroup, string> = {
  ...(Object.fromEntries(REASON_GROUPS.map((g) => [g.key, g.label])) as Record<(typeof REASON_GROUPS)[number]["key"], string>),
  other: "Other",
};
