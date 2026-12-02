import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** Staff: open (unresolved) contact messages, newest first. */
export async function GET() {
  if (!(await currentStaff())) return jsonError("Staff access only.", 403);
  const data = await prisma.contactMessage.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json({ data });
}

/** Staff: mark a message as resolved. */
export async function POST(request: Request) {
  if (!(await currentStaff())) return jsonError("Staff access only.", 403);
  const parsed = z.object({ id: z.string().min(1).max(60) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Missing message id.", 400);
  await prisma.contactMessage.updateMany({ where: { id: parsed.data.id, resolvedAt: null }, data: { resolvedAt: new Date() } });
  return NextResponse.json({ data: { ok: true } });
}
