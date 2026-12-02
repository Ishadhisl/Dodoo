import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { unsubscribeUrl } from "@/lib/newsletter";

export const runtime = "nodejs";

const input = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) });
const TOKEN_LIFETIME_MS = 60 * 60 * 1000;
// At most one confirmation email per address every 10 minutes.
const RESEND_COOLDOWN_MS = 10 * 60 * 1000;
const accepted = () => NextResponse.json({ data: { confirmationSent: true } }, { status: 202 });

export async function POST(request: Request) {
  const ipAllowed = await takeRateLimit(`newsletter:ip:${clientIp(request.headers)}`, 5, 60 * 60);
  if (!ipAllowed) return NextResponse.json({ error: "Too many sign-up attempts. Please try again later." }, { status: 429 });

  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const email = parsed.data.email;

  const existing = await prisma.newsletterSubscription.findUnique({ where: { email } });
  if (existing?.verifiedAt && !existing.unsubscribedAt) return accepted();
  // A confirmation was sent recently: answer the same way, but do not send another email.
  if (existing?.verifyExpiresAt && existing.verifyExpiresAt.getTime() - TOKEN_LIFETIME_MS > Date.now() - RESEND_COOLDOWN_MS) return accepted();

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const verifyExpiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS);
  await prisma.newsletterSubscription.upsert({
    where: { email },
    create: { email, verifyTokenHash: tokenHash, verifyExpiresAt },
    update: { unsubscribedAt: null, verifiedAt: null, verifyTokenHash: tokenHash, verifyExpiresAt }
  });
  const confirmUrl = new URL("/api/newsletter/confirm", process.env.APP_URL ?? "http://localhost:3000");
  confirmUrl.searchParams.set("token", token);
  try {
    await sendEmail(email, "Confirm your Dodoo newsletter subscription", `<p>Please confirm that you would like to receive occasional Dodoo emails.</p><p><a href="${confirmUrl}">Confirm subscription</a></p><p>This link expires in one hour. If you didn’t request this, ignore this email.</p><p style="font-size:12px;color:#555">Don’t want these emails? <a href="${unsubscribeUrl(email)}">Unsubscribe</a>.</p>`);
  } catch {
    return NextResponse.json({ error: "Email confirmation is temporarily unavailable. Please try again later." }, { status: 503 });
  }
  return accepted();
}
