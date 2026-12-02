import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, staffDenied } from "@/lib/http";
import { colomboNow, parseIsoDate } from "@/lib/hours";

export const runtime = "nodejs";

const input = z.object({
  date: z.string().refine((v) => parseIsoDate(v) !== null, "Enter a real date (YYYY-MM-DD)."),
  name: z.string().trim().min(2).max(120),
  kind: z.enum(["POYA", "PUBLIC", "OTHER"])
});

/** Staff: holiday list. Dates are typed in by the admin from the official government calendar, never guessed. Warns when no Poya day is listed for this or next year. */
export async function GET() {
  if (!(await currentStaff())) return staffDenied();
  const year = Number(colomboNow(new Date()).isoDate.slice(0, 4));
  const rows = await prisma.holiday.findMany({ where: { date: { gte: new Date(`${year}-01-01T00:00:00Z`) } }, orderBy: { date: "asc" }, take: 500 });
  const data = rows.map((h) => ({ id: h.id, date: h.date.toISOString().slice(0, 10), name: h.name, kind: h.kind }));
  const warnings = [year, year + 1]
    .filter((y) => !data.some((h) => h.kind === "POYA" && h.date.startsWith(String(y))))
    .map((y) => `No Poya days are entered for ${y}. Care centers set to close on Poya days will show as open until you add them.`);
  return NextResponse.json({ data, warnings });
}

export async function POST(request: Request) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the holiday." }, { status: 400 });
  const date = parseIsoDate(parsed.data.date)!;
  const holiday = await prisma.holiday.upsert({
    where: { date_kind: { date, kind: parsed.data.kind } },
    create: { date, name: parsed.data.name, kind: parsed.data.kind },
    update: { name: parsed.data.name },
    select: { id: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "holiday.saved", resource: "holiday", resourceId: holiday.id } });
  return NextResponse.json({ data: holiday }, { status: 201 });
}
