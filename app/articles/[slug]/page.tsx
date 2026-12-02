import { Icon } from "@/app/icons";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

// Only images from this host are shown (it is also the only image host the CSP allows).
import { mediaUrl } from "@/lib/media-url";
const IMAGE_HOST = /^https:\/\/images\.unsplash\.com\//;
const SAMPLE_IMAGE = /^\/samples\/[a-z0-9-]+-(650|1200)\.webp$/;
// Ask Unsplash for the size we actually show (a 1400px photo is ~2 MB; a card thumbnail needs ~600px).
const sized = (url: string, width: number) => url.replace(/([?&])w=\d+/, `$1w=${width}`);
// Cover photos: an uploaded photo (media/...) or an image address. Only addresses we know how to resize are resized.
const coverSrc = (value: string | null, width: number) => { const url = mediaUrl(value); return url ? (IMAGE_HOST.test(url) ? sized(url, width) : url) : null; };

/** Tiny safe formatter: "## " headings, "- " lists, **bold**, ![alt](url) images. No HTML from the database is rendered. */
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part
  );
}

function renderBody(body: string): React.ReactNode[] {
  return body.replace(/\r/g, "").split(/\n{2,}/).map((block, i) => {
    const lines = block.split("\n").filter((l) => l.trim());
    if (!lines.length) return null;
    const image = lines.length === 1 ? lines[0].match(/^!\[([^\]]*)\]\((\S+)\)$/) : null;
    if (image) {
      if (!IMAGE_HOST.test(image[2]) && !SAMPLE_IMAGE.test(image[2])) return null;
      return (
        <figure key={i} className="article-figure">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={IMAGE_HOST.test(image[2]) ? sized(image[2], 900) : image[2]} alt={image[1]} loading="lazy" />
          {image[1] ? <figcaption>{image[1]}</figcaption> : null}
        </figure>
      );
    }
    if (lines[0].startsWith("## ")) {
      const rest = lines.slice(1).join("\n");
      return (
        <section key={i}>
          <h2>{inline(lines[0].slice(3))}</h2>
          {rest ? renderBody(rest) : null}
        </section>
      );
    }
    if (lines.every((l) => l.startsWith("- "))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.slice(2))}</li>)}</ul>;
    return <p key={i}>{inline(lines.join(" "))}</p>;
  });
}

async function getArticle(slug: string) {
  return prisma.article.findFirst({
    where: { slug, status: "PUBLISHED", publishedAt: { lte: new Date() } },
    select: { slug: true, title: true, summary: true, body: true, category: true, authorName: true, reviewerName: true, publishedAt: true, coverImageUrl: true, coverImageAlt: true }
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = await getArticle((await params).slug);
  if (!article) return { title: "Article not found — Dodoo" };
  return {
    title: `${article.title} — Dodoo`,
    description: article.summary,
    openGraph: { title: article.title, description: article.summary, ...(article.coverImageUrl ? { images: [article.coverImageUrl] } : {}) }
  };
}

export default async function ArticlePage({ params }: Props) {
  const article = await getArticle((await params).slug);
  if (!article) notFound();
  const words = article.body.replace(/!\[[^\]]*\]\([^)]*\)/g, "").split(/\s+/).length;
  const minutes = Math.max(1, Math.round(words / 200));
  const others = await prisma.article.findMany({
    where: { status: "PUBLISHED", publishedAt: { lte: new Date() }, slug: { not: article.slug } },
    select: { slug: true, title: true, category: true, coverImageUrl: true, coverImageAlt: true },
    orderBy: { publishedAt: "desc" },
    take: 2
  });

  return (
    <main className="article-page" id="home">
      <nav className="article-top"><Link href="/" className="brand-link">Dodoo<span>.</span></Link><Link href="/#articles"><Icon name="arrow-left" /> All articles</Link></nav>
      <header className="article-hero">
        <div className="article-hero-text">
          <span className="article-chip">{article.category}</span>
          <h1>{article.title}</h1>
          <p className="article-lead">{article.summary}</p>
          <p className="article-byline">
            By {article.authorName}
            {article.reviewerName ? ` · Reviewed by ${article.reviewerName}` : ""}
            {article.publishedAt ? ` · ${article.publishedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}` : ""}
            {` · ${minutes} min read`}
          </p>
        </div>
        {coverSrc(article.coverImageUrl, 1000) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="article-cover" src={coverSrc(article.coverImageUrl, 1000)!} alt={article.coverImageAlt ?? ""} />
        ) : null}
      </header>
      <article className="article-body">
        {renderBody(article.body)}
        <aside className="article-note"><Icon name="paw" /> General information only — not a diagnosis. If you are worried about your pet, contact your veterinarian.</aside>
      </article>
      {others.length ? (
        <section className="article-more">
          <h2>Keep reading</h2>
          <div className="article-more-grid">
            {others.map((o) => (
              <Link key={o.slug} href={`/articles/${o.slug}`} className="article-more-card">
                {coverSrc(o.coverImageUrl, 600) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={coverSrc(o.coverImageUrl, 600)!} alt={o.coverImageAlt ?? ""} loading="lazy" />
                ) : null}
                <span className="article-chip">{o.category}</span>
                <strong>{o.title}</strong>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
