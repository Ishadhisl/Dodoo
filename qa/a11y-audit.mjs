import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
const OUT = process.argv[2], SITE = "http://localhost:3100", PORT = 9336;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}/profile`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const getJson = async (p) => { for (let i = 0; i < 40; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(250); } } throw new Error("no chrome"); };
const connect = (url) => new Promise((res) => { const ws = new WebSocket(url); let id = 0; const pend = new Map(); ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pend.has(x.id)) { pend.get(x.id)(x.result); pend.delete(x.id); } }; ws.onopen = () => res({ send: (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }) }); });

const AUDIT = `(() => {
  const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const bgOf = (el) => { let layers = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none' && /url\\(/.test(s.backgroundImage) && e !== document.body) return null; const c = parse(s.backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let base = { r: 242, g: 247, b: 231 }; for (let i = layers.length - 1; i >= 0; i--) { const c = layers[i]; base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) }; } return base; };
  const out = { tiny: [], lowContrast: [], checked: 0, noName: [], unlabelled: [], noAlt: [], dupIds: [], emptyLinks: [], headings: [] };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const seen = new Set();
  while (walker.nextNode()) {
    const n = walker.currentNode; if (!n.textContent.trim()) continue; const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || el.offsetParent === null && s.position !== 'fixed') continue;
    if (el.closest('script,style,noscript')) continue;
    const fs = parseFloat(s.fontSize); const label = el.textContent.trim().slice(0, 40);
    if (fs < 12) out.tiny.push(fs + 'px "' + label + '"');
    const fg = parse(s.color), bg = bgOf(el); if (!fg || !bg) continue; out.checked++;
    const a = fg.a; const f2 = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
    const L1 = lum(f2.r, f2.g, f2.b), L2 = lum(bg.r, bg.g, bg.b); const ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
    const large = fs >= 24 || (fs >= 18.66 && parseInt(s.fontWeight) >= 700); const need = large ? 3 : 4.5;
    if (ratio < need) out.lowContrast.push(ratio.toFixed(2) + ':1 (need ' + need + ') ' + fs + 'px "' + label + '"');
  }
  for (const b of document.querySelectorAll('button,[role=button]')) { if (b.offsetParent === null) continue; const name = (b.innerText || '').trim() || b.getAttribute('aria-label') || b.getAttribute('title'); if (!name) out.noName.push(b.className || b.outerHTML.slice(0, 50)); }
  for (const i of document.querySelectorAll('input:not([type=hidden]),select,textarea')) { if (i.offsetParent === null) continue; const has = i.getAttribute('aria-label') || i.id && document.querySelector('label[for="' + i.id + '"]') || i.closest('label') || i.getAttribute('placeholder'); if (!has) out.unlabelled.push(i.name || i.id || i.tagName); }
  for (const i of document.images) if (!i.hasAttribute('alt')) out.noAlt.push(i.src.slice(-40));
  const ids = {}; for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1; out.dupIds = Object.entries(ids).filter(([, c]) => c > 1).map(([k]) => k);
  for (const a of document.querySelectorAll('a[href]')) { if (a.offsetParent === null) continue; if (!((a.innerText || '').trim() || a.getAttribute('aria-label'))) out.emptyLinks.push(a.getAttribute('href')); }
  out.headings = [...document.querySelectorAll('h1,h2,h3')].map((h) => h.tagName);
  out.h1count = out.headings.filter((h) => h === 'H1').length;
  return out;
})()`;

try {
  await getJson("/json/version");
  const page = await connect((await getJson("/json/list")).find((t) => t.type === "page").webSocketDebuggerUrl);
  await page.send("Page.enable"); await page.send("Runtime.enable");
  const run = async (label, w, h, mobile, url) => {
    await page.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await page.send("Page.navigate", { url }); await sleep(4500);
    const r = (await page.send("Runtime.evaluate", { expression: AUDIT, returnByValue: true })).result.value;
    console.log(`\n=== ${label} (${w}px) — ${r.checked} text elements measured`);
    console.log(" text below 12px:", r.tiny.length, r.tiny.slice(0, 4).join(" | "));
    console.log(" low contrast:", r.lowContrast.length, "\n   " + r.lowContrast.slice(0, 8).join("\n   "));
    console.log(" buttons without a name:", r.noName.length, r.noName.slice(0, 3).join(" | "));
    console.log(" fields without a label:", r.unlabelled.length, r.unlabelled.slice(0, 3).join(" | "));
    console.log(" images without alt attribute:", r.noAlt.length, " | duplicate ids:", r.dupIds.join(",") || "none", " | links without text:", r.emptyLinks.length, " | h1 count:", r.h1count);
    return r;
  };
  const all = {};
  all.home = await run("Home page", 1280, 900, false, SITE);
  all.homeMobile = await run("Home page mobile", 390, 800, true, SITE);
  all.article = await run("Article page", 1280, 900, false, SITE + "/articles/sample-signs-dog-feels-best");
  all.privacy = await run("Privacy page", 1280, 900, false, SITE + "/privacy");
  // Admin dashboard (needs A11Y_ADMIN_EMAIL / A11Y_ADMIN_PASSWORD of a staff user in the QA database; see qa/make-qa-admin.mjs)
  if (process.env.A11Y_ADMIN_EMAIL) {
    await page.send("Page.navigate", { url: SITE }); await sleep(2500);
    const status = (await page.send("Runtime.evaluate", { expression: `fetch("/api/auth/sign-in/email",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:${JSON.stringify(process.env.A11Y_ADMIN_EMAIL)},password:${JSON.stringify(process.env.A11Y_ADMIN_PASSWORD)}})}).then(r=>r.status)`, awaitPromise: true, returnByValue: true })).result.value;
    console.log("admin sign-in status:", status);
    for (const [label, path] of [["Admin overview", "/admin"], ["Admin orders", "/admin/orders"], ["Admin products", "/admin/products"], ["Admin adoption", "/admin/adoption"], ["Admin messages", "/admin/messages"], ["Admin delivery", "/admin/delivery"], ["Admin care centers", "/admin/care-centers"], ["Admin holidays", "/admin/holidays"], ["Admin articles", "/admin/articles"]]) all[label] = await run(label, 1280, 900, false, SITE + path);
    for (const [label, path] of [["Admin overview mobile", "/admin"], ["Admin orders mobile", "/admin/orders"], ["Admin products mobile", "/admin/products"], ["Admin care centers mobile", "/admin/care-centers"]]) all[label] = await run(label, 390, 800, true, SITE + path);
  }
  writeFileSync(`${OUT}/a11y.json`, JSON.stringify(all, null, 1));
} finally { chrome.kill(); process.exit(0); }
