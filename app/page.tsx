import { readFile } from "node:fs/promises";
import path from "node:path";
import Script from "next/script";
import { loadLandingData, type ArticleCard, type PetCard, type ProductCard } from "@/lib/landing-data";

export const dynamic = "force-dynamic";

const esc = (v: string) => v.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

function formatPrice(minor: number, currency: string) {
  return new Intl.NumberFormat("en-LK", { style: "currency", currency }).format(minor / 100);
}

// A card photo, or the paw placeholder when there is no photo at all.
const photo = (src: string, alt: string) => src ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">` : `<span class="photo-placeholder" role="img" aria-label="${esc(alt || "No photo yet")}"><svg class="icon" aria-hidden="true"><use href="#i-paw"/></svg></span>`;

// These templates are the only place the cards are drawn; app.js only adds behaviour.
const petCard = (p: PetCard, i: number) =>
  `<article class="pet-card"><div class="pet-photo" data-detail="${i}">${photo(p.img, `${p.name}, an adoptable pet`)}<span class="pet-badge">${esc(p.tag)}</span><button type="button" class="save-button" aria-pressed="false" aria-label="Save ${esc(p.name)}" data-save="${i}"><svg class="icon" aria-hidden="true"><use href="#i-heart"/></svg></button></div><div class="pet-info"><div><h3><button type="button" class="pet-name" data-detail="${i}">${esc(p.name)}</button></h3><p>${esc(p.meta)}</p></div><button type="button" aria-label="Ask about ${esc(p.name)}" data-inquire="${i}"><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></button></div></article>`;

const stockNote = (p: ProductCard) => (typeof p.stock === "number" && p.stock === 0 ? `<span class="stock-note out">Out of stock</span>` : typeof p.stock === "number" && p.stock <= 5 ? `<span class="stock-note">Only ${p.stock} left</span>` : "");
const productCard = (p: ProductCard, i: number) =>
  `<article class="product-card"><div class="product-photo">${photo(p.img, p.name)}<span class="product-tag">${esc(p.tag)}</span></div><div class="product-info"><h3>${esc(p.name)}</h3><p>${esc(p.kind)}</p><strong>${esc(formatPrice(p.priceMinor, p.currency))}</strong>${stockNote(p)}${p.stock === 0 ? `<button type="button" class="add-button" aria-label="${esc(p.name)} is out of stock" disabled>+</button>` : `<button type="button" class="add-button" aria-label="Add ${esc(p.name)} to bag" data-product="${i}">+</button>`}</div></article>`;

const TAG_CLASSES = ["", " peach-tag", " yellow-tag"];
const articleCard = (a: ArticleCard, i: number) => {
  const href = a.slug ? `/articles/${encodeURIComponent(a.slug)}` : "#articles";
  const date = a.date ? new Date(a.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase() : "SAMPLE";
  return `<article class="article-card"><a href="${href}" class="article-photo">${photo(a.img, a.alt ?? "")}<span class="article-category${TAG_CLASSES[i % 3]}">${esc(a.category)}</span></a><div class="article-meta">ARTICLE <span>·</span> ${esc(date)}</div><h3>${esc(a.title)}</h3><a href="${href}" class="article-arrow" aria-label="Read ${esc(a.title)}"><svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></a></article>`;
};

/** The address the shop must be opened at (PayHere ties its secret to this host). Used to warn before sending a customer to PayHere from another address. */
function appOrigin() {
  try { return new URL(process.env.APP_URL ?? "").origin; } catch { return ""; }
}

/**
 * The WhatsApp community / group / channel invite link (WHATSAPP_COMMUNITY_URL in .env). Only a real WhatsApp invite address is accepted,
 * so a typo or a wrong value can never put some other site behind the button. Without a valid link the hero keeps its plain text.
 */
function whatsappCommunityUrl() {
  try {
    const u = new URL(process.env.WHATSAPP_COMMUNITY_URL ?? "");
    const ok = u.protocol === "https:" && ((u.hostname === "chat.whatsapp.com" && u.pathname.length > 1) || (["whatsapp.com", "www.whatsapp.com"].includes(u.hostname) && /^\/(channel|community)\//.test(u.pathname)));
    return ok ? u.toString() : "";
  } catch { return ""; }
}

export default async function HomePage() {
  const [html, data] = await Promise.all([readFile(path.join(process.cwd(), "public", "landing.html"), "utf8"), loadLandingData()]);
  // Comments are stripped first so a "<body>" written inside a comment can never be matched.
  let body = html.replace(/<!--[\s\S]*?-->/g, "").match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? "";
  body = body
    .replace(/<script\b(?=[^>]*\bsrc=["'][^"']*\bapp\.js["'])[^>]*>\s*<\/script>/gi, "")
    .replace('<div class="adoption-grid" id="adoption-grid"></div>', `<div class="adoption-grid" id="adoption-grid">${data.pets.map(petCard).join("")}</div>`)
    .replace('<div class="product-grid" id="product-grid"></div>', `<div class="product-grid" id="product-grid">${data.products.map(productCard).join("")}</div>`)
    .replace(/<div class="article-grid">[\s\S]*?<\/article><\/div>/, `<div class="article-grid">${data.articles.map(articleCard).join("")}</div>`)
    .replace(/© \d{4} Dodoo/, `© ${new Date().getFullYear()} Dodoo`);
  const community = whatsappCommunityUrl();
  if (community) body = body.replace('<span id="community-line">Join a community of pet people</span>', `<a class="community-link" id="community-line" href="${esc(community)}" target="_blank" rel="noopener noreferrer">Join our WhatsApp community <svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></a>`);
  if (!data.petsAreSamples) body = body.replace(/<p class="sample-note">Illustrative sample pets[^<]*<\/p>/, "");
  if (!data.articlesAreSamples) body = body.replace(/<p class="sample-note">Illustrative editorial cards[^<]*<\/p>/, "");
  if (!data.productsAreSamples) body = body.replace(/Illustrative products · /, "");

  // Data for app.js (cart, inquiries). "<" is escaped so the JSON cannot close the script tag.
  const json = JSON.stringify({ pets: data.pets, petsAreSamples: data.petsAreSamples, products: data.products, productsAreSamples: data.productsAreSamples, appOrigin: appOrigin() }).replace(/</g, "\u003c");
  return (
    <>
      <a className="skip-link" href="#home">Skip to content</a>
      <div dangerouslySetInnerHTML={{ __html: body }} />
      <script id="dodoo-data" type="application/json" dangerouslySetInnerHTML={{ __html: json }} />
      <Script src="/app.js" strategy="afterInteractive" />
    </>
  );
}
