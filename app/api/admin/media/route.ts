import { NextResponse } from "next/server";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { ImageError } from "@/lib/image-pipeline";
import { saveUploadedImage } from "@/lib/storage";

export const runtime = "nodejs";

/** Staff: upload one photo (multipart field "file"). Returns { key, url }; store the key on the product / article. */
export async function POST(request: Request) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  if (!(await takeRateLimit(`upload:staff:${staff.id}`, 60, 60 * 60))) return jsonError("Too many uploads. Please try again later.", 429);
  const form = await request.formData().catch(() => null);
  try {
    return NextResponse.json({ data: await saveUploadedImage(form?.get("file")) }, { status: 201 });
  } catch (error) {
    if (error instanceof ImageError) return jsonError(error.message, error.status);
    return jsonError("The photo could not be saved. Please try again.", 500);
  }
}
