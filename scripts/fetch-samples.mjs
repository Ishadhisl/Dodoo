// Downloads the Unsplash sample photos used by the site into public/samples/ as WebP, so the site never depends on
// Unsplash being reachable.  Usage:  node scripts/fetch-samples.mjs   (needs the `sharp` package, already a dependency)
// Output per photo: <id>-650.webp and <id>-1200.webp (cards / big images); the three small avatars also get <id>-160.webp.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const OUT = "public/samples";
const AVATARS = new Set(["photo-1534528741775-53994a69daeb", "photo-1500648767791-00dcc994a43e", "photo-1531123897727-8f129e1688ce"]);
const SOURCES = ["lib/landing-data.ts", "prisma/sample-articles.ts", "prisma/seed.ts", "public/landing.html"];
const ID_RE = /photo-\d{10,}-[0-9a-f]{12}/g;
const ids = new Set();
for (const f of SOURCES) for (const id of readFileSync(f, "utf8").match(ID_RE) ?? []) ids.add(id);

mkdirSync(OUT, { recursive: true });
let n = 0;
for (const id of ids) {
  const sizes = AVATARS.has(id) ? [160] : [650, 1200];
  if (sizes.every((w) => existsSync(path.join(OUT, `${id}-${w}.webp`)))) { console.log("have", id); continue; }
  const res = await fetch(`https://images.unsplash.com/${id}?auto=format&fit=crop&w=1400&q=85`);
  if (!res.ok) { console.error("FAILED", res.status, id); process.exitCode = 1; continue; }
  const src = Buffer.from(await res.arrayBuffer());
  for (const w of sizes) {
    const out = await sharp(src).resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    writeFileSync(path.join(OUT, `${id}-${w}.webp`), out);
    n++;
  }
  console.log("saved", id, sizes.join("/"));
}
let total = 0;
for (const f of readdirSync(OUT)) total += statSync(path.join(OUT, f)).size;
console.log(`\n${n} files written, ${(total / 1024).toFixed(0)} KB in ${OUT}`);
