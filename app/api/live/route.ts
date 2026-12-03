import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Is the web process up? Deliberately does NOT query the database, so a host health check never wakes (or keeps awake) a free serverless database. Use /api/health to check the database too. */
export function GET() {
  return NextResponse.json({ status: "ok" });
}
