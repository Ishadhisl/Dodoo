import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { escapeHtml, sendEmail } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorised(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Sends reminders that are due within the next 24 hours (email + in-app notification), once each.
 * Call it every hour from a scheduler:  curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/reminders
 */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: "Unauthorised." }, { status: 401 });
  const due = await prisma.reminder.findMany({
    where: { completedAt: null, notifiedAt: null, dueAt: { lte: new Date(Date.now() + 24 * 3600 * 1000) }, pet: { isArchived: false } },
    select: { id: true, title: true, details: true, dueAt: true, pet: { select: { name: true, owner: { select: { id: true, email: true, name: true } } } } },
    take: 200
  });
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  let emailed = 0;
  for (const r of due) {
    const when = r.dueAt.toLocaleString("en-GB", { timeZone: "Asia/Colombo", dateStyle: "medium", timeStyle: "short" });
    // Mark first so a crash or retry never sends the same reminder twice.
    const claimed = await prisma.reminder.updateMany({ where: { id: r.id, notifiedAt: null }, data: { notifiedAt: new Date() } });
    if (!claimed.count) continue;
    await prisma.notification.create({ data: { userId: r.pet.owner.id, type: "reminder.due", title: `${r.pet.name}: ${r.title}`.slice(0, 140), body: `Due ${when}.${r.details ? ` ${r.details}` : ""}`.slice(0, 300) } });
    try {
      await sendEmail(r.pet.owner.email, `Reminder for ${r.pet.name}: ${r.title}`, `<p>Hi ${escapeHtml(r.pet.owner.name || "there")},</p><p>A little reminder for <strong>${escapeHtml(r.pet.name)}</strong>: ${escapeHtml(r.title)} — due ${escapeHtml(when)}.</p>${r.details ? `<p>${escapeHtml(r.details)}</p>` : ""}<p><a href="${appUrl}/#pets">Open Dodoo</a></p>`);
      emailed++;
    } catch { /* in-app notification is already saved */ }
  }
  return NextResponse.json({ data: { due: due.length, emailed } });
}
