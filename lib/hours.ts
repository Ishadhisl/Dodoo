/**
 * Opening-hours helper for care centers (Sri Lanka time, Asia/Colombo).
 *
 * openingHours is JSON like { mon: "08:00-20:00", sat: "09:00-13:00, 15:00-18:00", sun: "Closed" };
 * a day can also be "Open 24 hours". A range such as 20:00-02:00 runs past midnight.
 *
 * What wins for "today", in this order:
 *   1. a closure the admin entered (temporary closure, or custom hours for those dates)
 *   2. a holiday the center observes (Poya day / public holiday, dates entered by the admin)
 *   3. the normal weekly hours
 */
export type OpenStatus = { status: "open" | "closed" | "unknown"; label: string; today: string | null };

export type HoursContext = {
  closedOnPoya?: boolean;
  closedOnPublicHolidays?: boolean;
  /** Holidays that fall on today's date in Sri Lanka. */
  holidays?: { kind: string; name?: string }[];
  /** Closures that cover today's date in Sri Lanka. */
  closures?: { reason: string; customHours?: string | null }[];
};

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const TIME_ZONE = "Asia/Colombo";

/** Today's date (YYYY-MM-DD), weekday index and minutes since midnight in Sri Lanka. */
export function colomboNow(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = get("weekday").slice(0, 3).toLowerCase();
  return {
    isoDate: `${get("year")}-${get("month")}-${get("day")}`,
    dayIndex: Math.max(0, DAYS.indexOf(day as (typeof DAYS)[number])),
    minutes: Number(get("hour")) * 60 + Number(get("minute"))
  };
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
export function parseDay(text: string): [number, number][] | "24h" | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^closed$/.test(t)) return [];
  if (/24\s*(h|hours|hrs)|open 24/.test(t)) return "24h";
  const ranges: [number, number][] = [];
  for (const part of t.split(",")) {
    const m = part.match(/(\d{1,2}:\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2})/);
    if (!m) return null;
    ranges.push([toMinutes(m[1]), toMinutes(m[2])]);
  }
  return ranges.length ? ranges : null;
}

const unknown = (today: string | null = null): OpenStatus => ({ status: "unknown", label: "Hours not listed — call ahead", today });

function statusFromDayText(todayText: string, minutes: number, hours: Record<string, unknown> | null, dayIndex: number): OpenStatus {
  const parsed = parseDay(todayText);
  if (parsed === null) return unknown(todayText);
  if (parsed === "24h") return { status: "open", label: "Open 24 hours", today: todayText };

  // Yesterday's late-night range (e.g. Monday 20:00-02:00) is still running in the early hours of today.
  if (hours) {
    const yesterday = parseDay(String(hours[DAYS[(dayIndex + 6) % 7]] ?? ""));
    if (Array.isArray(yesterday)) for (const [start, end] of yesterday) if (end < start && minutes < end) return { status: "open", label: `Open now · closes ${formatTime(end)}`, today: todayText };
  }
  for (const [start, end] of parsed) {
    const open = end > start ? minutes >= start && minutes < end : minutes >= start;
    if (open) return { status: "open", label: `Open now · closes ${formatTime(end)}`, today: todayText };
  }
  const later = parsed.map(([s]) => s).filter((s) => s > minutes).sort((a, b) => a - b)[0];
  if (later !== undefined) return { status: "closed", label: `Closed now · opens ${formatTime(later)}`, today: todayText };
  // Closed for the rest of today: find the next open day.
  if (hours) {
    for (let i = 1; i <= 7; i++) {
      const next = parseDay(String(hours[DAYS[(dayIndex + i) % 7]] ?? ""));
      if (Array.isArray(next) && next.length) return { status: "closed", label: `Closed now · opens ${i === 1 ? "tomorrow" : DAYS[(dayIndex + i) % 7]} ${formatTime(next[0][0])}`, today: todayText };
      if (next === "24h") return { status: "closed", label: "Closed now · opens tomorrow", today: todayText };
    }
  }
  return { status: "closed", label: "Closed now", today: todayText };
}

export function openStatus(openingHours: unknown, date = new Date(), ctx: HoursContext = {}): OpenStatus {
  const { dayIndex, minutes } = colomboNow(date);
  const hours = openingHours && typeof openingHours === "object" ? (openingHours as Record<string, unknown>) : null;

  // 1. Admin closures for today.
  const closure = ctx.closures?.[0];
  if (closure) {
    if (closure.customHours) {
      const custom = statusFromDayText(closure.customHours, minutes, null, dayIndex);
      return custom.status === "unknown" ? { status: "closed", label: `Special hours today: ${closure.customHours}`, today: closure.customHours } : { ...custom, label: `${custom.label} (special hours: ${closure.reason})` };
    }
    return { status: "closed", label: `Temporarily closed - ${closure.reason}`, today: "Closed" };
  }
  // 2. Holidays this center observes.
  for (const h of ctx.holidays ?? []) {
    if (h.kind === "POYA" && ctx.closedOnPoya) return { status: "closed", label: "Closed today - Poya day", today: "Closed" };
    if ((h.kind === "PUBLIC" || h.kind === "OTHER") && ctx.closedOnPublicHolidays) return { status: "closed", label: `Closed today - public holiday${h.name ? ` (${h.name})` : ""}`, today: "Closed" };
  }
  // 3. Normal weekly hours.
  if (!hours) return unknown();
  const todayText = hours[DAYS[dayIndex]];
  if (typeof todayText !== "string") {
    // No entry today, but a late-night range from yesterday may still be running.
    const carry = statusFromDayText("Closed", minutes, hours, dayIndex);
    return carry.status === "open" ? carry : unknown();
  }
  return statusFromDayText(todayText, minutes, hours, dayIndex);
}

/** True when the text is something the opening-hours parser understands, with sensible ranges (close after open, or an explicit overnight range). */
export function isValidDayText(text: string) {
  const parsed = parseDay(text);
  if (parsed === null) return false;
  if (parsed === "24h") return true;
  return parsed.every(([s, e]) => s !== e && s < 1440 && e < 1440);
}

/** "2026-12-25" -> Date at 00:00 UTC (how @db.Date columns are stored); null if it is not a real calendar date. */
export function parseIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : d;
}
