import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError } from "@/lib/http";

export const runtime = "nodejs";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const hoursText = z.string().trim().max(60).optional();
const input = z.object({
  name: z.string().trim().min(2).max(150),
  type: z.enum(["VETERINARY", "EMERGENCY_HOSPITAL", "GROOMING", "BOARDING", "TRAINING", "OTHER"]),
  address: z.string().trim().min(5).max(250),
  city: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional(),
  website: z.string().trim().url().max(200).optional(),
  services: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  // One text per day, e.g. "08:00-20:00", "09:00-13:00, 15:00-18:00", "Closed" or "Open 24 hours".
  hours: z.object(Object.fromEntries(DAYS.map((d) => [d, hoursText])) as Record<(typeof DAYS)[number], typeof hoursText>).default({})
});

/** Staff: add a verified care center (shown to the public straight away). */
export async function POST(request: Request) {
  const staff = await currentStaff();
  if (!staff) return jsonError("Staff access only.", 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the care center details.", issues: parsed.error.flatten() }, { status: 400 });
  const { hours, ...rest } = parsed.data;
  const openingHours = Object.fromEntries(Object.entries(hours).filter(([, v]) => v));
  const provider = await prisma.provider.create({
    data: { ...rest, countryCode: "LK", openingHours, verifiedAt: new Date(), isActive: true },
    select: { id: true, name: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "provider.created", resource: "provider", resourceId: provider.id } });
  return NextResponse.json({ data: provider }, { status: 201 });
}
