import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentAdmin, jsonError, adminDenied } from "@/lib/http";
import { isValidDayText, parseIsoDate } from "@/lib/hours";

export const runtime = "nodejs";

const date = z.string().refine((v) => parseIsoDate(v) !== null, "Enter a real date.");
const input = z.object({
  providerId: z.string().min(1),
  startDate: date,
  endDate: date.nullable().optional(), // null or missing = until further notice
  reason: z.string().trim().min(2).max(160),
  customHours: z.string().trim().max(80).refine((v) => v === "" || isValidDayText(v), "Special hours must look like 10:00-14:00.").optional()
}).refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "The end date can't be before the start date.", path: ["endDate"] });

/** Staff: add a closure for one care center (date range or until further notice, with optional special hours). */
export async function POST(request: Request) {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the closure." }, { status: 400 });
  const d = parsed.data;
  if (!(await prisma.provider.findUnique({ where: { id: d.providerId }, select: { id: true } }))) return jsonError("Care center not found.", 404);
  const closure = await prisma.providerClosure.create({
    data: { providerId: d.providerId, startDate: parseIsoDate(d.startDate)!, endDate: d.endDate ? parseIsoDate(d.endDate) : null, reason: d.reason, customHours: d.customHours || null },
    select: { id: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "closure.created", resource: "providerClosure", resourceId: closure.id } });
  return NextResponse.json({ data: closure }, { status: 201 });
}
