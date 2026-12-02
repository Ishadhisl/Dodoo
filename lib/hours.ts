/**
 * Opening-hours helper for care centers (Sri Lanka time).
 * openingHours is JSON like { mon: "08:00–20:00", sat: "09:00–13:00, 15:00–18:00", sun: "Closed" }
 * or "Open 24 hours" / "Closed" for a day.
 */
export type OpenStatus = { status: "open" | "closed" | "unknown"; label: string; today: string | null };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const TIME_ZONE = "Asia/Colombo";

function nowInColombo(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = get("weekday").slice(0, 3).toLowerCase();
  return { dayIndex: Math.max(0, DAYS.indexOf(day as (typeof DAYS)[number])), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};
const formatTime = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  const suffix = h >= 12 ? "pm" : "am";
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${suffix}`;
};

/** Returns [] for "closed", null if the text can't be understood, "24h" for always open. */
function parseDay(text: string): [number, number][] | "24h" | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^closed$/.test(t)) return [];
  if (/24\s*(h|hours|hrs)|open 24/.test(t)) return "24h";
  const ranges: [number, number][] = [];
  for (const part of t.split(",")) {
    const m = part.match(/(\d{1,2}:\d{2})\s*[-–—to]+\s*(\d{1,2}:\d{2})/);
    if (!m) return null;
    ranges.push([toMinutes(m[1]), toMinutes(m[2])]);
  }
  return ranges.length ? ranges : null;
}

export function openStatus(openingHours: unknown, date = new Date()): OpenStatus {
  if (!openingHours || typeof openingHours !== "object") return { status: "unknown", label: "Hours not listed — call ahead", today: null };
  const hours = openingHours as Record<string, unknown>;
  const { dayIndex, minutes } = nowInColombo(date);
  const todayText = hours[DAYS[dayIndex]];
  if (typeof todayText !== "string") return { status: "unknown", label: "Hours not listed — call ahead", today: null };
  const parsed = parseDay(todayText);
  if (parsed === null) return { status: "unknown", label: "Hours not listed — call ahead", today: todayText };
  if (parsed === "24h") return { status: "open", label: "Open 24 hours", today: todayText };

  for (const [start, end] of parsed) {
    // A range like 20:00–02:00 runs past midnight.
    const open = end > start ? minutes >= start && minutes < end : minutes >= start || minutes < end;
    if (open) return { status: "open", label: `Open now · closes ${formatTime(end)}`, today: todayText };
  }
  const later = parsed.map(([s]) => s).filter((s) => s > minutes).sort((a, b) => a - b)[0];
  if (later !== undefined) return { status: "closed", label: `Closed now · opens ${formatTime(later)}`, today: todayText };
  // Closed for the rest of today: find the next open day.
  for (let i = 1; i <= 7; i++) {
    const next = parseDay(String(hours[DAYS[(dayIndex + i) % 7]] ?? ""));
    if (Array.isArray(next) && next.length) return { status: "closed", label: `Closed now · opens ${i === 1 ? "tomorrow" : DAYS[(dayIndex + i) % 7]} ${formatTime(next[0][0])}`, today: todayText };
    if (next === "24h") return { status: "closed", label: "Closed now · opens tomorrow", today: todayText };
  }
  return { status: "closed", label: "Closed now", today: todayText };
}
