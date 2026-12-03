import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin-guard";
import { ArticlesManager, type AdminArticle } from "./articles-manager";

export const dynamic = "force-dynamic";

export default async function AdminArticles() {
  await requireStaff();
  const rows = await prisma.article.findMany({ select: { id: true, slug: true, title: true, status: true, category: true, publishedAt: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 100 });
  const articles: AdminArticle[] = rows.map((a) => ({ id: a.id, slug: a.slug, title: a.title, status: a.status, category: a.category, updated: a.updatedAt.toISOString().slice(0, 10) }));
  return (
    <>
      <h1>Articles</h1>
      <p className="adm-sub">Write a health or care article. Save it as a draft, or publish it straight away. The cover photo is uploaded here.</p>
      <ArticlesManager articles={articles} />
    </>
  );
}
