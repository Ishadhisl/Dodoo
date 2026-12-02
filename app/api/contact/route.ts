import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sendEmail, escapeHtml } from "@/lib/email";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { currentUser } from "@/lib/http";

export const runtime = "nodejs";

const input = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(100),
  email: z.string().trim().email("Enter a valid email address.").max(254).transform((v) => v.toLowerCase()),
  topic: z.enum(["Question", "Problem with the site", "Order or payment", "Adoption", "Care centers", "Other"]),
  message: z.string().trim().min(10, "Please write at least 10 characters.").max(3000)
});

/** Public contact / support form. Saved in the database so staff see it in the admin panel; staff are also emailed when SUPPORT_EMAIL is set. */
export async function POST(request: Request) {
  const ip = clientIp(request.headers);
  if (!(await takeRateLimit(`contact:ip:${ip}`, 5, 60 * 60))) return NextResponse.json({ error: "Too many messages. Please try again later." }, { status: 429 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, { status: 400 });
  const user = await currentUser().catch(() => null);
  const saved = await prisma.contactMessage.create({ data: { ...parsed.data, userId: user?.id ?? null } });
  const inbox = process.env.SUPPORT_EMAIL;
  if (inbox) {
    const d = parsed.data;
    sendEmail(inbox, `Dodoo support: ${d.topic}`, `<p><strong>${escapeHtml(d.name)}</strong> (${escapeHtml(d.email)}) wrote:</p><p>${escapeHtml(d.message).replace(/\n/g, "<br>")}</p><p style="font-size:12px;color:#555">Message id ${saved.id}</p>`).catch(() => undefined);
  }
  return NextResponse.json({ data: { received: true } }, { status: 201 });
}
