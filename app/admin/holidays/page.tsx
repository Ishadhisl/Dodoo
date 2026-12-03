import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-guard";
import { colomboNow } from "@/lib/hours";
import { HolidaysManager, type AdminHoliday } from "./holidays-manager";

export const dynamic = "force-dynamic";

export default async function AdminHolidays() {
  await requireAdmin();
  const year = Number(colomboNow(new Date()).isoDate.slice(0, 4));
  const rows = await prisma.holiday.findMany({ where: { date: { gte: new Date(`${year}-01-01T00:00:00Z`) } }, orderBy: { date: "asc" }, take: 500 });
  const holidays: AdminHoliday[] = rows.map((h) => ({ id: h.id, date: h.date.toISOString().slice(0, 10), name: h.name, kind: h.kind }));
  const warnings = [year, year + 1].filter((y) => !holidays.some((h) => h.kind === "POYA" && h.date.startsWith(String(y))))
    .map((y) => `No Poya days are entered for ${y}. Care centers set to close on Poya days will show as open until you add them.`);
  return (
    <>
      <h1>Holidays</h1>
      <p className="adm-sub">Type the dates from the official government holiday calendar. Dates change every year, so Dodoo never guesses them.</p>
      <HolidaysManager holidays={holidays} warnings={warnings} />
    </>
  );
}
