import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export const STAFF_ROLES = ["ADMIN", "MODERATOR"];

/** Signed-in user with an ADMIN or MODERATOR role, or null. */
export async function currentStaff() {
  const user = await currentUser();
  const role = (user as { role?: string } | null)?.role;
  return user && role && STAFF_ROLES.includes(role) ? user : null;
}

/** 401 when nobody is signed in, 403 when a signed-in user is not staff. */
export async function staffDenied() {
  return (await currentUser()) ? jsonError("Staff access only.", 403) : jsonError("Sign in as staff.", 401);
}
