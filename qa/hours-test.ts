// Quick test of lib/hours.ts:  npx tsx qa/hours-test.ts
import { openStatus } from "../lib/hours";

const H = { mon: "08:00-20:00", tue: "08:00-20:00", wed: "09:00-13:00, 15:00-18:00", thu: "Open 24 hours", fri: "Closed", sat: "20:00-02:00", sun: "Closed" };
const at = (iso: string) => new Date(`${iso}+05:30`); // Sri Lanka time. 2026-12-01 is a Tuesday.
let failed = 0;
const check = (name: string, got: string, want: RegExp) => { const ok = want.test(got); if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}  -> ${got}`); };

check("normal weekday, inside hours", openStatus(H, at("2026-12-01T10:00:00")).label, /^Open now · closes 8 pm/);
check("normal weekday, after closing", openStatus(H, at("2026-12-01T21:00:00")).label, /^Closed now · opens tomorrow 9 am$/);
check("split shift, lunch break", openStatus(H, at("2026-12-02T14:00:00")).label, /^Closed now · opens 3 pm$/);
check("split shift, afternoon", openStatus(H, at("2026-12-02T16:00:00")).label, /^Open now · closes 6 pm$/);
check("overnight range, same evening (Sat 23:00)", openStatus(H, at("2026-12-05T23:00:00")).label, /^Open now · closes 2 am$/);
check("overnight range, early next morning (Sun 01:00)", openStatus(H, at("2026-12-06T01:00:00")).label, /^Open now · closes 2 am$/);
check("overnight range has ended (Sun 03:00)", openStatus(H, at("2026-12-06T03:00:00")).status, /^closed$/);
check("Monday 20:00-02:00 also covers early Tuesday", openStatus({ mon: "20:00-02:00", tue: "08:00-12:00" }, at("2026-12-01T01:00:00")).label, /^Open now · closes 2 am$/);
check("24 hours", openStatus(H, at("2026-12-03T03:00:00")).label, /^Open 24 hours$/);
check("closed day", openStatus(H, at("2026-12-04T12:00:00")).status, /^closed$/);
check("no hours listed", openStatus({}, at("2026-12-01T10:00:00")).status, /^unknown$/);
check("Poya day, centre closes on Poya", openStatus(H, at("2026-12-01T10:00:00"), { closedOnPoya: true, holidays: [{ kind: "POYA", name: "Poya" }] }).label, /^Closed today - Poya day$/);
check("Poya day, centre stays open", openStatus(H, at("2026-12-01T10:00:00"), { closedOnPoya: false, holidays: [{ kind: "POYA" }] }).status, /^open$/);
check("public holiday", openStatus(H, at("2026-12-01T10:00:00"), { closedOnPublicHolidays: true, holidays: [{ kind: "PUBLIC", name: "Christmas Day" }] }).label, /^Closed today - public holiday \(Christmas Day\)$/);
check("holiday of a kind not observed", openStatus(H, at("2026-12-01T10:00:00"), { closedOnPublicHolidays: false, holidays: [{ kind: "PUBLIC" }] }).status, /^open$/);
check("closure with reason", openStatus(H, at("2026-12-01T10:00:00"), { closures: [{ reason: "Renovation" }] }).label, /^Temporarily closed - Renovation$/);
check("closure beats holiday and weekly hours", openStatus(H, at("2026-12-01T10:00:00"), { closedOnPoya: true, holidays: [{ kind: "POYA" }], closures: [{ reason: "Staff leave" }] }).label, /Temporarily closed - Staff leave/);
check("custom hours, inside", openStatus(H, at("2026-12-01T11:00:00"), { closures: [{ reason: "New Year Eve", customHours: "10:00-14:00" }] }).label, /^Open now · closes 2 pm \(special hours: New Year Eve\)$/);
check("custom hours, outside", openStatus(H, at("2026-12-01T15:00:00"), { closures: [{ reason: "New Year Eve", customHours: "10:00-14:00" }] }).status, /^closed$/);
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
