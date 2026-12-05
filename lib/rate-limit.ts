import { prisma } from "@/lib/prisma";

// Visitor address for rate-limit keys (TRUSTED_IP_HEADER / TRUSTED_PROXIES): see lib/client-ip.ts.
export { clientIp } from "@/lib/client-ip";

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
