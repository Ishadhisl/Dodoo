import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  if (!token || token.length > 200) return NextResponse.redirect(new URL("/?newsletter=invalid", appUrl));
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const subscription = await prisma.newsletterSubscription.findFirst({ where: { verifyTokenHash: tokenHash, verifyExpiresAt: { gt: new Date() } }, select: { id: true } });
  if (!subscription) return NextResponse.redirect(new URL("/?newsletter=invalid", appUrl));
  await prisma.newsletterSubscription.update({ where: { id: subscription.id }, data: { verifiedAt: new Date(), verifyTokenHash: null, verifyExpiresAt: null } });
  return NextResponse.redirect(new URL("/?newsletter=confirmed", appUrl));
}
