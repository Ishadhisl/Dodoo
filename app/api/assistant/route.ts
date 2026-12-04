import { NextResponse } from "next/server";
import { z } from "zod";
import { TRIAGE_REPLIES, triage } from "@/lib/triage";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { askGemini, geminiConfigured, type ImagePart } from "@/lib/gemini";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIME = ["image/jpeg", "image/png", "image/webp"] as const;
const input = z.object({
  message: z.string().trim().max(2000).default(""),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) })).max(10).default([]),
  images: z.array(z.object({ mimeType: z.enum(MIME), data: z.string().max(Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 8) })).max(3).default([])
});

/** Checks the first bytes so a renamed file can't pretend to be an image. */
function looksLike(mimeType: string, bytes: Buffer) {
  if (mimeType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mimeType === "image/png") return bytes.subarray(0, 4).toString("hex") === "89504e47";
  return bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
}

/**
 * Health assistant. 1) The red-flag rule check always runs first, on the server.
 * 2) Urgent → fixed emergency reply, no AI. 3) Otherwise Gemini answers (with optional photos) if configured.
 */
export async function POST(request: Request) {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Use up to 3 JPG, PNG or WebP photos under 5 MB each, and a message under 2000 characters." }, { status: 400 });
  const { history, images } = parsed.data;
  const message = parsed.data.message || (images.length ? "Please look at these photos of my pet." : "");
  if (!message) return NextResponse.json({ error: "Please describe what you have noticed." }, { status: 400 });

  const level = triage([message, ...history.filter((t) => t.role === "user").map((t) => t.text)].join("\n"));
  const sinhala = /[඀-෿]/.test(message);
  const ruleReply = sinhala ? `${TRIAGE_REPLIES[level].si}\n\n${TRIAGE_REPLIES[level].en}` : TRIAGE_REPLIES[level].en;
  // Urgent messages are never rate limited and never wait for an AI.
  if (level === "urgent") return NextResponse.json({ data: { level, reply: ruleReply, source: "rules" } });

  if (!(await takeRateLimit(`assistant:ip:${clientIp(request.headers)}`, 30, 60 * 60))) {
    return NextResponse.json({ error: "Too many questions in a short time. Please try again later, or contact your vet." }, { status: 429 });
  }

  const imageParts: ImagePart[] = [];
  for (const img of images) {
    const bytes = Buffer.from(img.data, "base64");
    if (bytes.length > MAX_IMAGE_BYTES || !looksLike(img.mimeType, bytes)) return NextResponse.json({ error: "One of the photos is not a valid JPG, PNG or WebP under 5 MB." }, { status: 400 });
    imageParts.push({ mimeType: img.mimeType, data: img.data });
  }

  if (!geminiConfigured()) {
    return NextResponse.json({ data: { level, reply: imageParts.length ? `${ruleReply}\n\n(Photo review is not switched on yet.)` : ruleReply, source: "rules" } });
  }
  try {
    const answer = await askGemini(message, history, imageParts);
    const reply = level === "vet-soon" ? `${answer}\n\n${sinhala ? "කරුණාකර ඉක්මනින් ඔබේ පශු වෛද්‍යවරයා හමුවන්න." : "Because of what you described, please also check in with your vet soon."}` : answer;
    return NextResponse.json({ data: { level, reply, source: "gemini" } });
  } catch (error) {
    // Logged so the host's log page shows why the AI was skipped (bad key, quota, retired model name). Never logs the key or the message.
    console.error("[assistant] Gemini unavailable, using built-in guidance:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ data: { level, reply: ruleReply, source: "rules" } });
  }
}
