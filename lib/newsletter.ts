import { createHmac, timingSafeEqual } from "node:crypto";

function signingSecret() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET must be configured in production.");
  return secret ?? "local-development-only-secret-change-before-deploy-123456";
}

export function unsubscribeSignature(email: string) {
  return createHmac("sha256", signingSecret()).update(`newsletter-unsubscribe:${email.toLowerCase()}`).digest("base64url");
}

export function verifyUnsubscribeSignature(email: string, signature: string) {
  const expected = Buffer.from(unsubscribeSignature(email));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(email: string) {
  const url = new URL("/api/newsletter/unsubscribe", process.env.APP_URL ?? "http://localhost:3000");
  url.searchParams.set("email", email);
  url.searchParams.set("sig", unsubscribeSignature(email));
  return url.toString();
}
