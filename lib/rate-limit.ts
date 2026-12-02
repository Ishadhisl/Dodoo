import { prisma } from "@/lib/prisma";

/**
 * Client IP as seen by the app. Only trust a header that your host/proxy overwrites
 * (configure TRUSTED_IP_HEADER, e.g. "cf-connecting-ip" or "x-real-ip").
 * For x-forwarded-for we take the right-most entry: it is the one added by the
 * closest proxy, so a client cannot choose it by sending a fake header.
 */
export function clientIp(headers: Headers): string {
  const headerName = (process.env.TRUSTED_IP_HEADER || "x-forwarded-for").toLowerCase();
  const raw = headers.get(headerName);
  if (!raw) return "unknown";
  const parts = raw.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.at(-1) ?? "unknown";
}

/**
 * Fixed-window limiter stored in the same RateLimit table Better Auth uses
 * (keys are prefixed with "app:" so they never collide).
 * Returns true when the request is allowed.
 */
export async function takeRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const fullKey = `app:${key}`;
  const now = Date.now();
  const windowStart = now - windowSeconds * 1000;
  return prisma.$transaction(async (tx) => {
    const row = await tx.rateLimit.findUnique({ where: { key: fullKey } });
    if (!row || Number(row.lastRequest) < windowStart) {
      await tx.rateLimit.upsert({
        where: { key: fullKey },
        create: { id: fullKey, key: fullKey, count: 1, lastRequest: BigInt(now) },
        update: { count: 1, lastRequest: BigInt(now) }
      });
      return true;
    }
    if (row.count >= max) return false;
    await tx.rateLimit.update({ where: { key: fullKey }, data: { count: { increment: 1 } } });
    return true;
  });
}
