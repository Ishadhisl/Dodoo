import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyUnsubscribeSignature } from "@/lib/newsletter";

export const runtime = "nodejs";

async function unsubscribe(request: Request) {
  const url = new URL(request.url);
  const email = url.searchParams.get("email")?.trim().toLowerCase() ?? "";
  const sig = url.searchParams.get("sig") ?? "";
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  if (!email || email.length > 254 || !sig || !verifyUnsubscribeSignature(email, sig)) {
    return NextResponse.redirect(new URL("/?newsletter=unsubscribe-invalid", appUrl), 303);
  }
  await prisma.newsletterSubscription.updateMany({
    where: { email, unsubscribedAt: null },
    data: { unsubscribedAt: new Date(), verifyTokenHash: null, verifyExpiresAt: null }
  });
  return NextResponse.redirect(new URL("/?newsletter=unsubscribed", appUrl), 303);
}

// GET for the link in the email; POST for RFC 8058 one-click unsubscribe from mail clients.
export const GET = unsubscribe;
export const POST = unsubscribe;
