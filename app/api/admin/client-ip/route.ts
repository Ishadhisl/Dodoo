import { NextResponse } from "next/server";
import { currentAdmin, adminDenied } from "@/lib/http";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * Admin only: how the server sees YOUR address. After changing TRUSTED_IP_HEADER / TRUSTED_PROXIES on a new host,
 * open this while signed in as admin: "resolved" must be your own public address, not a proxy address (for example 10.x.x.x).
 */
export async function GET(request: Request) {
  if (!(await currentAdmin())) return adminDenied();
  const headers = Object.fromEntries(
    ["x-forwarded-for", "cf-connecting-ip", "true-client-ip", "x-real-ip", "forwarded"].map((name) => [name, request.headers.get(name)])
  );
  return NextResponse.json(
    { resolved: clientIp(request.headers), headers, trustedIpHeader: process.env.TRUSTED_IP_HEADER || null, trustedProxies: process.env.TRUSTED_PROXIES || null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
