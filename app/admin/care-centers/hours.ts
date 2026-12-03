// Turns the weekly opening-hours text ("08:00-20:00", "09:00-13:00, 15:00-18:00", "Closed", "Open 24 hours") into form fields and back.
// The saved format is unchanged; the server (lib/provider-input.ts) checks it again.
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
export const DAY_NAME: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

export type DayState = { closed: boolean; h24: boolean; from1: string; to1: string; from2: string; to2: string; overnight: boolean };
export const emptyDay = (): DayState => ({ closed: false, h24: false, from1: "", to1: "", from2: "", to2: "", overnight: false });

const pad = (t: string) => { const [h, m] = t.split(":"); return `${h.padStart(2, "0")}:${m}`; };

export function parseDayText(text?: string): DayState {
  const s = emptyDay();
  const t = (text ?? "").trim();
  if (!t) return s;
  if (/^closed$/i.test(t)) return { ...s, closed: true };
  if (/24\s*(h|hours|hrs)|open 24/i.test(t)) return { ...s, h24: true };
  const ranges = [...t.matchAll(/(\d{1,2}:\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2})/g)].map((m) => [pad(m[1]), pad(m[2])] as const);
  if (ranges[0]) { s.from1 = ranges[0][0]; s.to1 = ranges[0][1]; }
  if (ranges[1]) { s.from2 = ranges[1][0]; s.to2 = ranges[1][1]; }
  s.overnight = ranges.some(([a, b]) => b < a);
  return s;
}

/** Throws an Error with a plain message when the times don't make sense. */
export function serializeDay(day: Day, s: DayState): string {
  const name = DAY_NAME[day];
  if (s.closed) return "Closed";
  if (s.h24) return "Open 24 hours";
  const out: string[] = [];
  ([[s.from1, s.to1, true], [s.from2, s.to2, false]] as const).forEach(([from, to, first]) => {
    if (!from && !to) return;
    if (!from || !to) throw new Error(`${name}: fill in both the opening and the closing time.`);
    if (from === to) throw new Error(`${name}: opening and closing time are the same.`);
    if (to < from && !(s.overnight && first)) throw new Error(`${name}: closing time must be after opening time. Tick "Closes after midnight" if it really closes after midnight.`);
    out.push(`${from}-${to}`);
  });
  return out.join(", ");
}
