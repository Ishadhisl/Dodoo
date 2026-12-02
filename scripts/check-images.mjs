// HEAD-checks every external image URL used in the repo and prints OK / DEAD for each.
//   node scripts/check-images.mjs          (exit code 1 when something is dead)
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOTS = ["lib", "prisma", "app", "public/landing.html", "public/app.js"];
const SKIP = new Set(["node_modules", ".next", "generated", "vendor", "migrations"]);
// Unsplash photos are referenced either as full URLs or through a helper that takes the id, so we look for the id itself.
const ID_RE = /photo-\d{10,}-[0-9a-f]{12}/g;

function* files(p) {
  const st = statSync(p, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isFile()) { yield p; return; }
  for (const name of readdirSync(p)) if (!SKIP.has(name)) yield* files(path.join(p, name));
}

const found = new Map(); // url -> files
for (const root of ROOTS) for (const f of files(root)) {
  if (!/\.(ts|tsx|js|mjs|html|css)$/.test(f)) continue;
  for (const id of readFileSync(f, "utf8").match(ID_RE) ?? []) {
    const clean = `https://images.unsplash.com/${id}?auto=format&fit=crop&w=200&q=60`;
    if (!found.has(clean)) found.set(clean, new Set());
    found.get(clean).add(f.replaceAll("\\", "/"));
  }
}

let dead = 0;
for (const [url, where] of found) {
  let status = 0;
  try { status = (await fetch(url, { method: "HEAD", redirect: "follow" })).status; } catch { status = 0; }
  const ok = status >= 200 && status < 300;
  if (!ok) dead++;
  console.log(`${ok ? "OK  " : "DEAD"} ${status}  ${url.replace("https://images.unsplash.com/", "").slice(0, 28)}  <- ${[...where].join(", ")}`);
}
console.log(`\n${found.size} external image URLs, ${dead} dead.`);
process.exit(dead ? 1 : 0);
