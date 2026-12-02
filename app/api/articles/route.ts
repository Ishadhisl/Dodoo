import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const articles = await prisma.article.findMany({
    where: { status: "PUBLISHED", publishedAt: { lte: new Date() } },
    select: { id: true, slug: true, title: true, summary: true, category: true, authorName: true, reviewerName: true, sources: true, publishedAt: true },
    orderBy: { publishedAt: "desc" },
    take: 50
  });
  return NextResponse.json({ data: articles });
}
