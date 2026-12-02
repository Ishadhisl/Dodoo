import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError } from "@/lib/http";

export const runtime = "nodejs";

const input = z.object({
  title: z.string().trim().min(5).max(180),
  summary: z.string().trim().min(10).max(400),
  body: z.string().trim().min(50).max(50000),
  category: z.string().trim().min(2).max(80),
  reviewerName: z.string().trim().max(120).optional(),
  coverImageUrl: z.string().trim().regex(/^https:\/\/images\.unsplash\.com\/\S+$/, "Use an images.unsplash.com image URL.").optional(),
  coverImageAlt: z.string().trim().max(200).optional(),
  publish: z.boolean().default(false)
});

function slugify(title: string) {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 80) || "article";
  return `${base}-${Date.now().toString(36)}`;
}

/** Staff: list all articles (any status). */
export async function GET() {
  if (!(await currentStaff())) return jsonError("Staff access only.", 403);
  const data = await prisma.article.findMany({ select: { id: true, slug: true, title: true, status: true, category: true, publishedAt: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 100 });
  return NextResponse.json({ data });
}

/** Staff: write an article (draft or published). */
export async function POST(request: Request) {
  const staff = await currentStaff();
  if (!staff) return jsonError("Staff access only.", 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the article fields.", issues: parsed.error.flatten() }, { status: 400 });
  const { publish, ...data } = parsed.data;
  const article = await prisma.article.create({
    data: { ...data, slug: slugify(data.title), authorName: staff.name, status: publish ? "PUBLISHED" : "DRAFT", publishedAt: publish ? new Date() : null },
    select: { id: true, slug: true, status: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: publish ? "article.published" : "article.drafted", resource: "article", resourceId: article.id } });
  return NextResponse.json({ data: article }, { status: 201 });
}
