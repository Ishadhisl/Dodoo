import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentAdmin, jsonError, adminDenied } from "@/lib/http";
import { cleanHours, providerFields } from "@/lib/provider-input";

export const runtime = "nodejs";

// .partial() keeps the defaults of the original fields, so build the PATCH shape without defaults.
const patch = z.object(providerFields).partial().extend({ hours: providerFields.hours.optional() });

/** Staff: edit a care center (details, opening hours, Poya / public-holiday closing, hide it with isActive=false). */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);
  const parsed = patch.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the care center details." }, { status: 400 });
  // Only touch what the request actually contained (zod defaults must not silently reset flags).
  const sent = new Set(Object.keys(body ?? {}));
  const { hours, ...rest } = parsed.data;
  const data = Object.fromEntries(Object.entries(rest).filter(([k]) => sent.has(k)));
  try {
    await prisma.provider.update({ where: { id }, data: { ...data, ...(sent.has("hours") && hours ? { openingHours: cleanHours(hours) } : {}), dataUpdatedAt: new Date() } });
  } catch {
    return jsonError("Care center not found.", 404);
  }
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "provider.updated", resource: "provider", resourceId: id } });
  return NextResponse.json({ data: { id } });
}
