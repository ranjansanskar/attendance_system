/*
 * Search helpers shared by server pages and browser components (no server-only imports).
 * A search box finds a record by its text (name, roll number, subject…) or by a batch's timing:
 * "4pm", "4:30 pm", "16:00", "4" (any time starting at 4), "mon", "every day".
 */

type Rule = { days: number[]; start_time: string; end_time: string };

const DAYS = [
  ["sun", "sunday"],
  ["mon", "monday"],
  ["tue", "tuesday"],
  ["wed", "wednesday"],
  ["thu", "thursday"],
  ["fri", "friday"],
  ["sat", "saturday"],
];

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** "4 pm" → "4pm", "4:30 PM" → "4:30pm", so a time stays one search word. */
function words(query: string) {
  return query
    .toLowerCase()
    .replace(/(\d)\s+(am|pm)\b/g, "$1$2")
    .split(/\s+/)
    .filter(Boolean);
}

function timeTokens(t: string) {
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return [];
  const h12 = h % 12 || 12;
  const ap = h >= 12 ? "pm" : "am";
  const mm = String(m || 0).padStart(2, "0");
  const out = [`${String(h).padStart(2, "0")}${mm}`, `${h}${mm}`, `${h12}${mm}${ap}`, `${h12}${mm}`];
  if (!m) out.push(`${h12}${ap}`, `${h12}`, `${h}`);
  return out;
}

/** Search words for a batch timetable: every start/end time in several spellings, and the days. */
export function scheduleTokens(schedule: Rule[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const r of schedule ?? []) {
    for (const t of [r.start_time, r.end_time]) for (const x of timeTokens(t ?? "")) out.add(x);
    if (r.days.length === 7) out.add("everyday").add("daily");
    for (const d of r.days) for (const x of DAYS[d] ?? []) out.add(x);
  }
  return [...out];
}

export type Searchable = { text: string; tokens?: string[] };

/**
 * True when every typed word is found: inside the text (ignoring dots, spaces and capitals),
 * or at the start of a timing word (so "2pm" doesn't match 12 PM).
 */
export function matchesSearch(query: string, ...items: Searchable[]) {
  const ws = words(query);
  if (!ws.length) return true;
  const text = items.map((i) => i.text).join(" ").toLowerCase();
  const textClean = clean(text);
  const tokens = items.flatMap((i) => i.tokens ?? []);
  return ws.every((w) => {
    const c = clean(w);
    return text.includes(w) || (!!c && textClean.includes(c)) || (!!c && tokens.some((t) => t.startsWith(c)));
  });
}
