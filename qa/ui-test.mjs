// Full UI test for Dodoo, driven through headless Chrome (CDP). Runs against the isolated QA server only.
//   node --experimental-websocket ui-test.mjs <outDir> <sweep|flows>
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const OUT = process.argv[2];
const MODE = process.argv[3] || "flows";
const SITE = "http://localhost:3100";
const MAILPIT = "http://localhost:8025";
const PORT = 9335;
const RUN = Date.now().toString(36);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Chrome + CDP
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}/profile-${MODE}-${RUN}`,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1280,900", "about:blank"
], { stdio: "ignore" });
const getJson = async (p) => { for (let i = 0; i < 40; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(250); } } throw new Error("Chrome did not start"); };
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const pending = new Map(); const listeners = [];
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { const { res, rej } = pending.get(x.id); pending.delete(x.id); if (x.error) rej(new Error(x.error.message)); else res(x.result); } else listeners.forEach((l) => l(x)); };
    // A browser call that never answers (for example a page stuck behind a JavaScript dialog) must fail the step, not hang the whole run.
    ws.onopen = () => resolve({ send: (method, params = {}) => new Promise((res, rej) => { const i = ++id; const timer = setTimeout(() => { pending.delete(i); rej(new Error(`browser call ${method} did not answer within 60 s`)); }, 60000); pending.set(i, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id: i, method, params })); }), on: (f) => listeners.push(f) });
    ws.onerror = reject;
  });
}

// ---------------------------------------------------------------- state, helpers
let step = "init";
const problems = [];      // console errors, exceptions, failed requests (tagged with the step that caused them)
const navRequests = [];   // document navigations (to see where a form submit goes)
const results = [];       // test results
const sweepRows = [];     // button sweep rows
const note = (kind, text) => problems.push({ step, kind, text: String(text).slice(0, 260) });

const version = await getJson("/json/version");
const browser = await connect(version.webSocketDebuggerUrl);
const page = await connect((await getJson("/json/list")).find((t) => t.type === "page").webSocketDebuggerUrl);
page.on((m) => {
  if (m.method === "Runtime.exceptionThrown") note("exception", m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") note("console.error", m.params.args.map((a) => a.value ?? a.description).join(" "));
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") note("log.error", `${m.params.entry.text} ${m.params.entry.url || ""}`);
  if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.startsWith(SITE)) note("http" + m.params.response.status, m.params.response.url.replace(SITE, ""));
  if (m.method === "Network.loadingFailed" && !m.params.canceled) note("net-failed", `${m.params.errorText} ${m.params.type}`);
  if (m.method === "Network.requestWillBeSent" && m.params.type === "Document") navRequests.push(m.params.request.url);
});
for (const d of ["Page", "Runtime", "Log", "Network", "DOM"]) await page.send(`${d}.enable`);
await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await page.send("Network.setBlockedURLs", { urls: ["*payhere.lk*"] });
await browser.send("Browser.grantPermissions", { origin: SITE, permissions: ["geolocation"] });

const js = async (expression) => {
  const r = await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text).split("\n")[0]);
  return r.result.value;
};
const waitFor = async (cond, ms = 8000, label = cond) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await js(cond); if (v) return v; } catch { /* page navigating */ } await sleep(200); } throw new Error(`timeout waiting for: ${String(label).slice(0, 90)}`); };
const shot = async (name) => { try { const r = await page.send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64")); } catch { /* ignore */ } };
const q = JSON.stringify;
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
let ipCounter = 10;
const newIp = async () => { ipCounter++; await page.send("Network.setExtraHTTPHeaders", { headers: { "x-forwarded-for": `10.99.${Math.floor(ipCounter / 250)}.${ipCounter % 250}` } }); };

const go = async (url, settle = 1500) => {
  await page.send("Page.navigate", { url });
  await sleep(300);
  await waitFor("document.readyState==='complete'", 15000).catch(() => {});
  await sleep(settle);
};
const exists = (sel) => js(`!!document.querySelector(${q(sel)})`);
const text = (sel) => js(`(document.querySelector(${q(sel)})?.innerText||'').trim()`);
const clickSel = async (sel) => { ok(await js(`(()=>{const e=document.querySelector(${q(sel)});if(!e)return false;e.click();return true})()`), `click: not found ${sel}`); };
const clickText = async (t, root = "document") => {
  const r = await js(`(()=>{const k=${q(t.toLowerCase())};const els=[...${root}.querySelectorAll('button,a,[role=button],summary')].filter(e=>e.offsetParent!==null&&(((e.innerText||'')+' '+(e.getAttribute('aria-label')||'')).toLowerCase().includes(k)));if(!els.length)return false;els[0].click();return true})()`);
  ok(r, `click: no visible control with text "${t}"`);
};
const fill = async (sel, value) => ok(await js(`(()=>{const e=document.querySelector(${q(sel)});if(!e)return false;const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set;set.call(e,${q(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`), `fill: not found ${sel}`);
const submit = async (sel) => ok(await js(`(()=>{const f=document.querySelector(${q(sel)});if(!f)return false;f.requestSubmit();return true})()`), `submit: not found ${sel}`);
// Puts a real file into an <input type=file> (also hidden ones), exactly like choosing it in the file dialog.
const makePhoto = async (name, color = "#88aa44") => { const sharp = (await import("sharp")).default; const f = `${path.resolve(OUT)}/${name}`; await sharp({ create: { width: 800, height: 600, channels: 3, background: color } }).jpeg().toFile(f); return f; };
const setFile = async (sel, file) => {
  const { root } = await page.send("DOM.getDocument", { depth: 1 });
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel });
  if (!nodeId) throw new Error(`file input not found: ${sel}`);
  await page.send("DOM.setFileInputFiles", { nodeId, files: [path.resolve(file)] });
};
// Several files into one <input type=file multiple>
const setFiles = async (sel, files) => {
  const { root } = await page.send("DOM.getDocument", { depth: 1 });
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel });
  if (!nodeId) throw new Error(`file input not found: ${sel}`);
  await page.send("DOM.setFileInputFiles", { nodeId, files: files.map((f) => path.resolve(f)) });
};
const modalOpen = () => exists("#modal-root .modal");
const modalText = () => text("#modal-root .modal");
const key = async (k, code, vk) => { for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk }); };
const closeModal = async () => { if (await modalOpen()) { await clickSel("#modal-root .modal-close"); await sleep(250); } };
const waitModal = (re, ms = 8000) => waitFor(`/${re}/i.test(document.querySelector('#modal-root .modal')?.innerText||'')`, ms, `modal text /${re}/`);
const waitToast = (re, ms = 8000) => waitFor(`(()=>{const t=document.querySelector('.toast');return t&&t.classList.contains('show')&&/${re}/i.test(t.textContent)})()`, ms, `toast /${re}/`);

async function T(id, title, fn) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(id)) return;
  step = `${id} ${title}`;
  const t0 = Date.now();
  try { await fn(); results.push({ id, title, status: "PASS", ms: Date.now() - t0 }); console.log("PASS", id, title); }
  catch (e) { results.push({ id, title, status: "FAIL", ms: Date.now() - t0, detail: String(e.message).slice(0, 300) }); console.log("FAIL", id, title, "->", e.message); await shot(`FAIL-${id.replace(/[^a-z0-9]/gi, "_")}`); await closeModal().catch(() => {}); }
}

// Mailpit helpers (emails of the QA server land there)
async function mailLink(to, pattern, ms = 20000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()).messages ?? [];
    for (const m of list) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      const links = [...(full.HTML || "").matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&"));
      const hit = links.find((l) => pattern.test(l));
      if (hit) return hit;
    }
    await sleep(400);
  }
  return null;
}
const psql = (sql) => execFileSync("docker", ["exec", "dodoo-postgres-1", "psql", "-U", "dodoo", "-d", "dodoo_qa", "-tAc", sql], { encoding: "utf8" }).trim();

// UI flows used by several tests
async function uiSignUp(name, email, pw) {
  await newIp(); await go(SITE);
  await clickSel('[data-action="account"]'); await waitModal("welcome to dodoo");
  await clickText("Create an account", "document.querySelector('#modal-root')"); await waitFor("!!document.querySelector('#account-form[data-mode=signup]')");
  await fill("#account-form input[name=name]", name); await fill("#account-form input[name=email]", email); await fill("#account-form input[name=password]", pw);
  await submit("#account-form"); await waitModal("check your email", 12000);
  const link = await mailLink(email, /verify-email/); ok(link, "verification email never arrived in Mailpit");
  await go(link, 2000);
}
async function uiSignIn(email, pw, first) {
  await newIp(); await go(SITE);
  const label = await text(".account-label");
  if (label === first) return;
  if (label !== "My account") await uiSignOut();
  await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#account-form')");
  await fill("#account-form input[name=email]", email); await fill("#account-form input[name=password]", pw);
  await submit("#account-form");
  await waitFor(`document.querySelector('.account-label')?.textContent.trim()===${q(first)} || location.pathname.startsWith('/admin')`, 12000, "header shows the signed-in name (staff are sent to /admin)");
}
async function uiSignOut() { if (String(await js("location.pathname")).startsWith('/admin')) await go(SITE, 1000); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#signout-button')"); await clickSel("#signout-button"); await waitFor("document.querySelector('.account-label')?.textContent.trim()==='My account'", 8000, "signed out"); }

// ================================================================ SWEEP: click every control on the landing page
async function sweep() {
  await go(SITE, 3500);
  const LIST = `(()=>[...document.querySelectorAll('button,a[href],summary,[role=button]')].filter(e=>!e.closest('#modal-root')&&e.offsetParent!==null&&!e.disabled))()`;
  const describe = `(els)=>els.map((e,i)=>({i,tag:e.tagName.toLowerCase(),label:((e.innerText||'').trim()||e.getAttribute('aria-label')||e.className||'').replace(/\\s+/g,' ').slice(0,48),href:e.getAttribute('href')||'',action:e.dataset.action||''}))`;
  const list = await js(`(${describe})(${LIST})`);
  console.log("controls found:", list.length);
  for (const el of list) {
    step = `sweep #${el.i} ${el.tag} "${el.label}"`;
    console.log(`  ${el.i + 1}/${list.length} ${el.tag} "${el.label}" ${el.href || el.action}`);
    const row = { n: el.i + 1, kind: el.tag, label: el.label, target: el.href || el.action || "", effect: "", verdict: "" };
    try {
      const external = /^(mailto:|tel:|https?:)/.test(el.href);
      if (external) {
        row.effect = "external link (not clicked)"; row.verdict = /^mailto:[^@\s]+@[^@\s]+$/.test(el.href) || /^https?:\/\/\S+$/.test(el.href) ? "OK" : "CHECK";
        sweepRows.push(row); continue;
      }
      if (el.href.startsWith("#") && el.href.length > 1 && !el.action) {
        row.effect = `scroll to ${el.href}`; row.verdict = (await js("localStorage.clear(); 1"), await go(SITE, 800), await exists(el.href)) ? "OK" : "BROKEN (no such section)";
        sweepRows.push(row); continue;
      }
      if (el.href.startsWith("/")) {
        const status = await js(`fetch(${q(el.href)}).then(r=>r.status)`);
        row.effect = `opens ${el.href} (HTTP ${status})`; row.verdict = status === 200 ? "OK" : "BROKEN";
        sweepRows.push(row); continue;
      }
      await js("localStorage.clear(); 1");
      await go(SITE, 2600);
      if (/no thanks|yes, personali/i.test(el.label)) await waitFor("!!document.querySelector('#for-you .personalise-card')", 8000, "personalise card");
      await page.send("Emulation.setGeolocationOverride", { latitude: 6.9271, longitude: 79.8612, accuracy: 30 });
      await js(`(()=>{window.__mut=0;new MutationObserver(m=>{window.__mut+=m.length}).observe(document.body,{childList:true,subtree:true,attributes:true});window.__url=location.href;window.__hash=location.hash;1})()`);
      const clicked = await js(`(()=>{const els=${LIST};const e=els[${el.i}];if(!e)return 'gone';
        if(e.closest('#care-search')) document.querySelector('#location-input').value='Colombo';
        if(e.closest('#newsletter-form')) document.querySelector('#newsletter-email').value='qa-sweep-${RUN}@example.test';
        e.click();return 'ok'})()`);
      if (clicked === "gone") { row.effect = "element not present on reload"; row.verdict = "SKIP"; sweepRows.push(row); continue; }
      await sleep(el.action === "location" || el.label.toLowerCase().includes("find care") ? 7000 : 1100);
      const eff = await js(`(()=>{const t=document.querySelector('.toast');const m=document.querySelector('#modal-root .modal');return {modal:m?(m.querySelector('h2')?.innerText||'dialog'):'',toast:t&&t.classList.contains('show')?t.textContent.slice(0,60):'',hash:location.hash!==window.__hash?location.hash:'',url:location.href!==window.__url?location.pathname:'',mut:window.__mut,care:(document.querySelector('.care-result')?.innerText||'').slice(0,50),news:(document.querySelector('.newsletter-status')?.innerText||'').slice(0,50)}})()`);
      const parts = [];
      if (eff.modal) parts.push(`dialog "${eff.modal}"`);
      if (eff.toast) parts.push(`toast "${eff.toast}"`);
      if (eff.hash) parts.push(`moved to ${eff.hash}`);
      if (eff.url) parts.push(`navigated ${eff.url}`);
      if (eff.news) parts.push(`status "${eff.news}"`);
      if (!parts.length && eff.mut > 3) parts.push(`page updated (${eff.mut} DOM changes)`);
      if (!parts.length && /no thanks/i.test(el.label) && (await js("!document.querySelector('#for-you .personalise-card')"))) parts.push("personalise card hidden");
      row.effect = parts.join("; ") || "NO VISIBLE EFFECT";
      row.verdict = parts.length ? "OK" : "NO EFFECT";
      sweepRows.push(row);
    } catch (e) { row.effect = `error: ${e.message}`.slice(0, 120); row.verdict = "ERROR"; sweepRows.push(row); }
  }
}

// ================================================================ FLOWS
async function flows() {
  const pw = "Passw0rd!UiQa1";
  const A = { name: "Owner Anna", email: `qa-ui-anna-${RUN}@example.test`, first: "Owner" };
  const B = { name: "Buyer Bimal", email: `qa-ui-bimal-${RUN}@example.test`, first: "Buyer" };
  const E = { name: "Admin Eshan", email: `qa-ui-eshan-${RUN}@example.test`, first: "Admin" };

  // ---------- Page basics
  await T("A1", "Page loads: title, one h1, landmarks, language", async () => {
    await go(SITE);
    const r = await js(`({title:document.title,h1:document.querySelectorAll('h1').length,header:!!document.querySelector('header'),nav:!!document.querySelector('nav'),main:!!document.querySelector('main'),footer:!!document.querySelector('footer'),lang:document.documentElement.lang})`);
    ok(/Dodoo/.test(r.title) && r.h1 === 1 && r.header && r.nav && r.main && r.footer && r.lang === "en", JSON.stringify(r));
  });
  await T("A2", "Brand fonts (DM Sans, Manrope) load", async () => {
    const r = await js(`document.fonts.ready.then(()=>[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family.replace(/"/g,'')))`);
    ok(r.some((f) => /DM Sans/i.test(f)) && r.some((f) => /Manrope/i.test(f)), `loaded: ${r.join(",")}`);
  });
  await T("A3", "Server-rendered HTML has cards, brand 'Dodoo.' and current year", async () => {
    const html = await (await fetch(SITE)).text();
    const n = (re) => (html.match(re) || []).length;
    ok(n(/class="pet-card"/g) >= 1 && n(/class="product-card"/g) >= 1 && n(/class="article-card"/g) >= 1, "cards missing in server HTML");
    ok(html.includes(`© ${new Date().getFullYear()} Dodoo`) && /Dodoo<span class="brand-period">/.test(html), "year/brand wrong");
  });
  await T("A4", "Every image on the home page loads (lazy images included)", async () => {
    await go(SITE, 1000);
    const h = await js("document.body.scrollHeight");
    for (let y = 0; y < h; y += 500) { await js(`window.scrollTo(0,${y});1`); await sleep(220); }
    await sleep(1500);
    const bad = await js(`[...document.images].filter(i=>!(i.complete&&i.naturalWidth>0)).map(i=>i.src.slice(-60))`);
    ok(bad.length === 0, `${bad.length} broken: ${bad.join(" | ")}`);
  });
  await T("A5", "No sideways scrolling (desktop)", async () => { await go(SITE, 800); ok(!(await js("document.documentElement.scrollWidth>innerWidth")), "page wider than window"); });
  await T("A6", "Skip-to-content link is the first Tab stop", async () => { await go(SITE, 800); await key("Tab", "Tab", 9); ok(await js("document.activeElement?.classList.contains('skip-link')"), "first Tab did not focus skip link"); });
  await T("A7", "Background is light green with paw pattern", async () => {
    const r = await js(`(()=>{const s=getComputedStyle(document.body);return {c:s.backgroundColor,img:s.backgroundImage.slice(0,20)}})()`);
    ok(r.c === "rgb(242, 247, 231)" && r.img.startsWith("url("), JSON.stringify(r));
  });

  // ---------- Dialog behaviour
  await T("B1", "Dialog: labelled, Escape still works after Tab, focus returns", async () => {
    await go(SITE, 1200); await js("document.querySelector('[data-action=\"account\"]').focus();1"); await clickSel('[data-action="account"]'); await waitModal("welcome to dodoo");
    const a = await js(`(()=>{const d=document.querySelector('#modal-root .modal');return {role:d.getAttribute('role'),modal:d.getAttribute('aria-modal'),lab:d.getAttribute('aria-labelledby'),inside:d.contains(document.activeElement)}})()`);
    ok(a.role === "dialog" && a.modal === "true" && a.lab && a.inside, JSON.stringify(a));
    await key("Tab", "Tab", 9); await key("Escape", "Escape", 27); await sleep(300);
    ok(!(await modalOpen()), "Escape did not close dialog after Tab");
    ok(await js(`document.activeElement?.dataset.action==='account'`), "focus did not return to the button");
  });
  await T("B2", "Dialog: Tab key stays trapped inside", async () => {
    await clickSel('[data-action="search"]'); await waitModal("what are you looking for");
    for (let i = 0; i < 9; i++) { await key("Tab", "Tab", 9); ok(await js("document.querySelector('#modal-root .modal').contains(document.activeElement)"), `focus escaped on Tab #${i + 1}`); }
    await key("Escape", "Escape", 27);
  });
  await T("B3", "Dialog closes with the × button and by clicking outside", async () => {
    await clickSel('[data-action="cart"]'); await waitModal("little finds"); await clickSel("#modal-root .modal-close"); await sleep(250); ok(!(await modalOpen()), "× did not close");
    await clickSel('[data-action="cart"]'); await waitModal("little finds");
    await js(`document.querySelector('#modal-root .modal-backdrop').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));1`); await sleep(250); ok(!(await modalOpen()), "backdrop click did not close");
  });

  // ---------- Search
  for (const [word, hash] of [["vet", "#care"], ["shop", "#shop"], ["article", "#articles"], ["adopt", "#adoption"], ["sick", "#health"]]) {
    await T("C" + word, `Search "${word}" jumps to ${hash}`, async () => {
      await go(SITE, 1000); await clickSel('[data-action="search"]'); await waitModal("what are you looking for");
      await fill("#site-search input", word); await submit("#site-search"); await sleep(600);
      ok((await js("location.hash")) === hash && !(await modalOpen()), `hash=${await js("location.hash")}`);
    });
  }
  await T("C-none", "Search with no match says so (does not guess)", async () => {
    await clickSel('[data-action="search"]'); await waitModal("what are you looking for"); await fill("#site-search input", "zzzzqq"); await submit("#site-search");
    await waitFor(`/nothing matched/i.test(document.querySelector('#search-status')?.innerText||'')`); await closeModal();
  });

  // ---------- Account (signed out)
  await T("D1", "Sign-in with wrong password shows an error and re-enables the button", async () => {
    await newIp(); await go(SITE, 1000); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#account-form')");
    await fill("#account-form input[name=email]", "nobody@example.test"); await fill("#account-form input[name=password]", "WrongPassword1!"); await submit("#account-form");
    await waitFor(`(document.querySelector('#account-status')?.innerText||'').length>3`); ok(await js("!document.querySelector('#account-form button[type=submit]').disabled"), "button stayed disabled");
    await closeModal();
  });
  await T("D2", "Sign-up: password shorter than 8 characters is blocked by the form", async () => {
    await go(SITE, 1000); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#account-form')"); await clickText("Create an account", "document.querySelector('#modal-root')");
    await waitFor("!!document.querySelector('#account-form[data-mode=signup]')");
    await fill("#account-form input[name=name]", "Short Pw"); await fill("#account-form input[name=email]", `qa-short-${RUN}@example.test`); ok((await js("document.querySelector('#account-form input[name=password]').getAttribute('minlength')")) === "8", "password field has no minlength=8");
    const r = await js(`fetch('/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Short Pw',email:'qa-short2-${RUN}@example.test',password:'abc',callbackURL:location.origin})}).then(async r=>({status:r.status}))`);
    ok(r.status >= 400 && r.status < 500, `server accepted a 3-character password (HTTP ${r.status})`);await closeModal(); });
  await T("D3", "'Forgot your password' → reset email → reset page → new password works", async () => {
    await uiSignUp("Reset Rita", `qa-ui-reset-${RUN}@example.test`, pw);
    const email = `qa-ui-reset-${RUN}@example.test`;
    await newIp(); await go(SITE, 1000); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#account-form')");
    await clickText("Reset it", "document.querySelector('#modal-root')"); await waitFor("!!document.querySelector('#reset-form')");
    await fill("#reset-form input[name=email]", email); await submit("#reset-form"); await waitModal("if that email is registered");
    const link = await mailLink(email, /reset-password/); ok(link, "reset email missing");
    await go(link, 1500);
    await waitFor("!!document.querySelector('input[name=password]')");
    ok(/Dodoo/.test(await text(".brand")) && !/dodoo\./.test(await text(".brand")), "reset page brand is not 'Dodoo.'");
    await fill("input[name=password]", "N3wPassw0rd!UiQa"); await fill("input[name=confirm]", "N3wPassw0rd!UiQa"); await submit("form");
    await waitFor(`/password has been changed/i.test(document.body.innerText)`, 8000, "reset success message");
    await uiSignIn(email, "N3wPassw0rd!UiQa", "Reset"); await uiSignOut();
  });

  await T("D4", "Signing in with an unverified account explains it and sends a new verification email", async () => {
    const email = `qa-ui-unverified-${RUN}@example.test`;
    await newIp(); await go(SITE, 800);
    await js(`fetch('/api/auth/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Unverified Una',email:'${email}',password:'Passw0rd!UiQa1',callbackURL:location.origin})}).then(r=>r.status)`);
    ok(await mailLink(email, /verify-email/), "no first verification email");
    const countMails = async () => ((await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}" subject:"Verify"`)}`)).json()).messages ?? []).length;
    const before = await countMails();
    await newIp(); await go(SITE, 800); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#account-form')");
    await fill("#account-form input[name=email]", email); await fill("#account-form input[name=password]", "Passw0rd!UiQa1"); await submit("#account-form");
    await waitFor(`/isn.t verified yet/i.test(document.querySelector('#account-status')?.innerText||'')`, 10000, "friendly 'not verified' message");
    for (let i = 0; i < 20 && (await countMails()) <= before; i++) await sleep(400);
    ok((await countMails()) > before, "no new verification email after the sign-in attempt");
    await closeModal();
  });

  await T("D5", "Password eye icon shows and hides the password (sign-in and sign-up)", async () => {
    await go(SITE, 1000); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#account-form .pw-toggle')");
    await fill("#account-form input[name=password]", "MySecret123");
    ok((await js("document.querySelector('#account-form input[name=password]').type")) === "password", "password should start hidden");
    await clickSel("#account-form .pw-toggle"); await shot("shot-password-eye");
    ok((await js("document.querySelector('#account-form input[name=password]').type")) === "text" && (await js("document.querySelector('#account-form .pw-toggle').getAttribute('aria-pressed')")) === "true", "eye did not reveal the password");
    ok((await js("document.querySelector('#account-form input[name=password]').value")) === "MySecret123", "typed password was lost");
    await clickSel("#account-form .pw-toggle");
    ok((await js("document.querySelector('#account-form input[name=password]').type")) === "password", "eye did not hide the password again");
    await clickText("Create an account", "document.querySelector('#modal-root')"); await waitFor("!!document.querySelector('#account-form[data-mode=signup] .pw-toggle')");
    await closeModal();
  });
  await T("D6", "'Make Dodoo yours' check-boxes are laid out in two tidy columns", async () => {
    await go(SITE, 800); await js("localStorage.clear();1"); await go(SITE, 2500); await clickSel("#personalise-yes"); await waitModal("make dodoo yours");
    const r = await js(`(()=>{const f=[...document.querySelectorAll('#prefs-form fieldset')];const rows=f.map(x=>{const l=[...x.querySelectorAll('label')];const ys=new Set(l.map(e=>Math.round(e.getBoundingClientRect().top)));return {labels:l.length,rows:ys.size,wide:l.every(e=>e.getBoundingClientRect().width>80)}});const box=document.querySelector('#prefs-form input[type=checkbox]').getBoundingClientRect();return {rows,box:Math.round(box.width)}})()`);
    await shot("shot-personalise"); ok(r.rows.length === 2 && r.rows.every((x) => x.labels === 4 && x.rows === 2 && x.wide) && r.box >= 18, JSON.stringify(r)); await closeModal();
  });

  await T("CT1", "Footer 'Contact us' and 'Support' open a working contact form (not a dead mail link)", async () => {
    await go(SITE, 1200);
    const hrefs = await js("[...document.querySelectorAll('.site-footer a')].filter(a=>/contact us|support/i.test(a.innerText)).map(a=>a.getAttribute('href'))");
    ok(hrefs.length === 2 && hrefs.every((h) => !/^mailto:/.test(h)), "footer still uses mailto: " + JSON.stringify(hrefs));
    await clickText("Contact us", "document.querySelector('.site-footer')"); await waitModal("contact dodoo");
    await fill("#contact-form input[name=name]", "UI Tester"); await fill("#contact-form input[name=email]", `ui-contact-${RUN}@example.test`);
    await fill("#contact-form textarea[name=message]", "Hello from the automatic UI test. Please ignore this message.");
    await shot("shot-contact-form");
    await submit("#contact-form"); await waitFor("/thank you/i.test(document.querySelector('#modal-root')?.innerText||'')", 8000, "thank-you message");
    await closeModal();
    await clickText("Support", "document.querySelector('.site-footer')"); await waitModal("contact dodoo");
    ok((await js("document.querySelector('#contact-form select[name=topic]').value")) === "Problem with the site", "Support link should preselect the topic");
    await submit("#contact-form"); await sleep(400);
    ok(/contact dodoo/i.test(await js("document.querySelector('#modal-root')?.innerText||''")), "empty form should not close the dialog"); await closeModal();
  });

  // ---------- Cart (signed out)
  await T("E1", "Cart: add the same product twice, quantity, total, remove", async () => {
    await go(SITE, 1000); await js("localStorage.removeItem('dodoo-cart');1"); await go(SITE, 1200);
    await clickSel("[data-product='0']"); await clickSel("[data-product='0']"); await sleep(300);
    ok((await text(".cart-count")) === "2", `count=${await text(".cart-count")}`);
    await clickSel('[data-action="cart"]'); await waitModal("little finds");
    ok(/LKR/.test(await modalText()), "prices are not in LKR");
    await clickSel("[data-qty='0'][data-delta='1']"); await waitFor("document.querySelector('.cart-count').textContent==='3'");
    await clickSel("[data-qty='0'][data-delta='-1']"); await waitFor("document.querySelector('.cart-count').textContent==='2'");
    await clickSel("[data-remove='0']"); await waitFor("document.querySelector('.cart-count').textContent==='0'"); ok(/taking a little nap/i.test(await modalText()), "empty-cart message missing"); await closeModal();
  });
  await T("E2", "Checkout while signed out asks you to sign in", async () => {
    await clickSel("[data-product='1']"); await clickSel('[data-action="cart"]'); await waitModal("little finds"); await clickSel("#checkout-button");
    await waitModal("welcome to dodoo"); ok(/sign in to check out/i.test(await modalText()), "no sign-in prompt"); await closeModal();
  });

  // ---------- Care centers
  await T("F1", "Care search by city (Colombo): map, cards, status, hours, directions link", async () => {
    await go(SITE, 1200); await fill("#location-input", "Colombo"); await submit("#care-search"); await waitFor("document.querySelectorAll('.care-card').length>=2", 12000);
    await waitFor("document.querySelectorAll('.map-pin').length>=2", 12000, "map pins");
    const r = await js(`({cards:document.querySelectorAll('.care-card').length,status:[...document.querySelectorAll('.care-card .status')].map(e=>e.innerText),dir:[...document.querySelectorAll('.care-card a')].some(a=>/google\\.com\\/maps\\/dir/.test(a.href)),tile:!!document.querySelector('.leaflet-tile-loaded')})`);
    ok(r.status.every((s) => /open|closed|hours/i.test(s)) && r.dir, JSON.stringify(r));
    await clickText("Opening hours", "document.querySelector('#modal-root')"); ok(await js("!!document.querySelector('.care-card details[open] .hours-list')"), "hours did not expand");
    await closeModal();
  });
  await T("F2", "Care search by postcode (00700) finds the clinic", async () => {
    await fill("#location-input", "00700"); await submit("#care-search"); await waitFor("document.querySelectorAll('.care-card').length===1", 10000); await closeModal();
  });
  await T("F3", "Care search with no data (Kurunegala) shows the Google Map fallback", async () => {
    await fill("#location-input", "Kurunegala"); await submit("#care-search"); await waitFor("!!document.querySelector('iframe.care-map-google')", 10000);
    ok(/Care centers/i.test(await modalText()) && /on Google Maps/i.test(await modalText()), "heading/disclaimer missing"); await closeModal();
  });
  await T("F4", "Search box needs at least 2 characters (no empty request)", async () => {
    await fill("#location-input", "a"); await submit("#care-search"); await sleep(600); ok(!(await modalOpen()), "opened a dialog for 1 character"); await fill("#location-input", "");
  });
  await T("F5", "'Use my location' (Colombo GPS) shows nearest clinics with distance", async () => {
    await page.send("Emulation.setGeolocationOverride", { latitude: 6.9271, longitude: 79.8612, accuracy: 30 });
    await go(SITE, 1000); await clickSel('[data-action="location"]'); await waitFor("document.querySelectorAll('.care-card').length>=2", 15000);
    ok(/km away/.test(await modalText()), "no distance shown"); await closeModal();
  });
  await T("F6", "'Use my location' (Kurunegala GPS) shows Google Map for your spot", async () => {
    await page.send("Emulation.setGeolocationOverride", { latitude: 7.4863, longitude: 80.3647, accuracy: 30 });
    await go(SITE, 1000); await clickSel('[data-action="location"]'); await waitFor("!!document.querySelector('iframe.care-map-google')", 15000);
    ok(/ll=7\.4863,80\.3647/.test(await js("document.querySelector('iframe.care-map-google').src")), "iframe not centred on the GPS point"); await closeModal();
  });

  // ---------- Health assistant
  await T("G1", "Chatbot: urgent English message → emergency alert (no AI)", async () => {
    await go(SITE, 1000); await clickSel('[data-action="health"]'); await waitModal("ask dodoo");
    await fill("#health-message", "My dog can’t stand up and ate chocolate"); await submit("#health-form");
    await waitFor("!!document.querySelector('.assistant-bubble[role=alert]')", 15000); ok(/emergency/i.test(await text(".assistant-bubble[role=alert]")), "no emergency wording");
  });
  await T("G2", "Chatbot: urgent Sinhala message → emergency alert", async () => {
    await fill("#health-message", "මගේ බල්ලාට හුස්ම ගන්න අමාරුයි"); await submit("#health-form");
    await waitFor("document.querySelectorAll('.assistant-bubble[role=alert]').length>=2", 15000);
  });
  await T("G3", "Chatbot: normal question → Gemini answer", async () => {
    await closeModal(); await clickSel('[data-action="health"]'); await waitModal("ask dodoo");
    await fill("#health-message", "What vaccines does a puppy need?"); await submit("#health-form");
    await waitFor("/Answers by Dodoo AI/i.test(document.querySelector('#ai-mode')?.innerText||'')", 60000, "'Answers by Dodoo AI' note");
    ok((await js("document.querySelectorAll('.assistant-bubble').length")) >= 2, "no answer bubble");
  });
  await T("G4", "Chatbot photos: valid PNG accepted, text file and 4 files rejected", async () => {
    await closeModal(); await clickSel('[data-action="health"]'); await waitModal("ask dodoo");
    const png = `${OUT}/ok.png`; writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
    const txt = `${OUT}/bad.txt`; writeFileSync(txt, "not an image");
    const doc = await page.send("DOM.getDocument", { depth: 0 }); const node = await page.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#health-files" });
    await page.send("DOM.setFileInputFiles", { files: [txt], nodeId: node.nodeId }); await waitToast("up to 3 jpg", 4000);
    ok((await js("document.querySelector('#health-files').files.length")) === 0, "text file was kept");
    await page.send("DOM.setFileInputFiles", { files: [png], nodeId: node.nodeId }); await sleep(400);
    ok((await js("document.querySelector('#health-files').files.length")) === 1, "valid PNG rejected");
    await page.send("DOM.setFileInputFiles", { files: [png, png, png, png], nodeId: node.nodeId }); await waitToast("up to 3|three", 4000);
    await page.send("DOM.setFileInputFiles", { files: [png], nodeId: node.nodeId });
    await fill("#health-message", "Is this skin spot normal?"); await submit("#health-form");
    await waitFor("document.querySelectorAll('.assistant-bubble').length>=2", 60000, "answer after photo question"); await closeModal();
  });

  // ---------- Personalise / feed
  await T("H1", "First visit shows a small 'Make Dodoo yours' card (not a popup)", async () => {
    await go(SITE, 800); await js("localStorage.clear();1"); await go(SITE, 2500);
    ok(await exists("#personalise-yes") && !(await modalOpen()), "card missing or popup opened");
  });
  await T("H2", "Personalise → choose pets/city → 'For you' shows picture cards", async () => {
    await clickSel("#personalise-yes"); await waitModal("make dodoo yours");
    await js(`document.querySelector('#prefs-form input[value=DOG]').checked=true;document.querySelector('#prefs-form input[value=adopt]').checked=true;document.querySelector('#prefs-form input[value=health]').checked=true;1`);
    await fill("#prefs-form input[name=city]", "Colombo"); await submit("#prefs-form"); await waitFor("document.querySelectorAll('#for-you .feed-card').length>=2", 8000);
    await sleep(1500); const r = await js(`({cards:document.querySelectorAll('#for-you .feed-card').length,imgs:[...document.querySelectorAll('#for-you .feed-card img')].filter(i=>i.complete&&i.naturalWidth>0).length})`);
    ok(r.cards >= 2 && r.imgs >= 2, JSON.stringify(r));
  });
  await T("H3", "'Change my interests' reopens the questions; 'No thanks' hides the card", async () => {
    await clickSel("#edit-prefs"); await waitModal("make dodoo yours"); await closeModal();
    await js("localStorage.clear();1"); await go(SITE, 2500); await clickSel("#personalise-no"); await sleep(800);
    ok(await exists("#for-you .feed-card") && !(await exists("#personalise-yes")), "feed did not replace the card");
  });

  await T("H4", "Interests 'Birds' and 'Small animals' show those pets with details, and matching shop items", async () => {
    await go(SITE, 800); await js("localStorage.setItem('dodoo-prefs', JSON.stringify({species:['BIRD','SMALL_ANIMAL'],city:'',interests:['adopt','shop']}));1"); await go(SITE, 3500);
    await js("document.querySelector('#for-you').scrollIntoView();1"); await sleep(1500); await shot("shot-for-you-birds");
    const r = await js(`[...document.querySelectorAll('#for-you .feed-card')].map(c=>({tag:c.querySelector('.feed-tag').innerText,title:c.querySelector('strong').innerText,sub:c.querySelector('small').innerText}))`);
    const pets = r.filter((c) => c.tag === "ADOPT");
    ok(pets.length >= 4 && pets.every((c) => /old/.test(c.sub) && /(bird|songbird|rabbit|hamster|guinea|small animal)/i.test(c.sub)), "pets without details: " + JSON.stringify(pets));
    ok(!pets.some((c) => /Dog|Cat|beagle|Indie|Mixed/i.test(c.sub)), "a dog/cat leaked into the bird/small-animal feed");
    const shop = r.filter((c) => c.tag === "SHOP"); ok(shop.length >= 2 && shop.every((c) => /bird|hay|hamster/i.test(c.title)), "shop items not matching: " + JSON.stringify(shop));
  });

  // ---------- Adoption cards
  await T("I1", "Heart button toggles and is remembered after reload", async () => {
    await go(SITE, 1200); await clickSel("[data-save='0']"); await sleep(300); ok(await js("document.querySelector('[data-save=\"0\"]').getAttribute('aria-pressed')==='true'"), "not saved");
    await go(SITE, 1200); ok(await js("document.querySelector('[data-save=\"0\"]').getAttribute('aria-pressed')==='true'"), "not remembered");
    await clickSel("[data-save='0']"); await sleep(300);
  });
  await T("I2", "'Ask about' while signed out asks you to sign in", async () => {
    await clickSel("[data-inquire='0']"); await waitModal("welcome to dodoo"); ok(/sign in to send a message/i.test(await modalText()), "no prompt"); await closeModal();
  });

  // ---------- Newsletter
  await T("J1", "Newsletter: invalid email is blocked by the form", async () => {
    await go(SITE, 1000); await fill("#newsletter-email", "not-an-email"); ok(await js("document.querySelector('#newsletter-form').checkValidity()===false"), "accepted a bad email");
  });
  await T("J2", "Newsletter: sign up → email with confirm link → confirmed", async () => {
    await newIp(); const email = `qa-ui-news-${RUN}@example.test`; await go(SITE, 1000);
    await fill("#newsletter-email", email); await submit("#newsletter-form"); await waitFor(`/check your inbox/i.test(document.querySelector('.newsletter-status')?.innerText||'')`);
    const link = await mailLink(email, /newsletter\/confirm/); ok(link, "confirmation email missing");
    await go(link, 2000); ok(/subscribed/i.test(await text(".newsletter-status")), `status="${await text(".newsletter-status")}"`);
  });
  await T("J3", "Newsletter: unsubscribe link in the email works", async () => {
    const email = `qa-ui-news-${RUN}@example.test`; const link = await mailLink(email, /newsletter\/unsubscribe/); ok(link, "no unsubscribe link in email");
    await go(link, 2000); ok(/unsubscribed/i.test(await text(".newsletter-status")), `status="${await text(".newsletter-status")}"`);
  });

  // ---------- Articles & legal pages
  await T("K1", "Each article page opens, shows its cover image and loads all images", async () => {
    for (const slug of ["sample-signs-dog-feels-best", "sample-tick-fever-basics", "sample-cat-vaccines"]) {
      await go(`${SITE}/articles/${slug}`, 1200);
      const h = await js("document.body.scrollHeight"); for (let y = 0; y < h; y += 400) { await js(`window.scrollTo(0,${y});1`); await sleep(200); } await waitFor("[...document.images].every((i)=>i.complete)", 20000).catch(() => {});
      const r = await js(`({h1:document.querySelector('h1')?.innerText,cover:!!document.querySelector('.article-cover')&&document.querySelector('.article-cover').naturalWidth>0,broken:[...document.images].filter(i=>!(i.complete&&i.naturalWidth>0)).length,more:document.querySelectorAll('.article-more-card').length})`);
      ok(r.h1 && r.cover && r.broken === 0 && r.more >= 1, `${slug}: ${JSON.stringify(r)}`);
    }
    await go(`${SITE}/articles/does-not-exist`, 800); ok(/404|not found|could not be found/i.test(await js("document.body.innerText")), "unknown article did not show 'not found'");
  });
  await T("K2", "Privacy and Terms pages, robots.txt, sitemap.xml, icons", async () => {
    for (const p of ["/privacy", "/terms"]) { await go(SITE + p, 600); ok(await exists("h1"), `${p} has no heading`); }
    for (const p of ["/robots.txt", "/sitemap.xml", "/icon.svg", "/pwa-icon/192", "/manifest.webmanifest"]) ok((await fetch(SITE + p)).status === 200, `${p} not 200`);
  });

  // ---------- Mobile
  await T("L1", "Mobile (390px): no sideways scroll, menu opens and closes", async () => {
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await go(SITE, 1500); ok(!(await js("document.documentElement.scrollWidth>innerWidth")), "page wider than phone");
    await clickSel(".menu-toggle"); ok((await js("document.querySelector('.menu-toggle').getAttribute('aria-expanded')")) === "true" && await js("document.querySelector('.main-nav').classList.contains('open')"), "menu did not open");
    await clickText("Shop", "document.querySelector('.main-nav')"); await sleep(400); ok((await js("document.querySelector('.menu-toggle').getAttribute('aria-expanded')")) === "false", "menu stayed open after tapping a link");
    await shot("mobile-home");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  });

  // ---------- Signed-in flows
  await T("M1", "Sign up three people by email verification (owner, adopter, admin)", async () => {
    for (const u of [A, B, E]) await uiSignUp(u.name, u.email, pw);
    psql(`UPDATE "User" SET role='ADMIN' WHERE email='${E.email}'`);
  });
  await T("M2", "Sign in shows name; account dialog; sign out", async () => {
    await uiSignIn(A.email, pw, A.first); await clickSel('[data-action="account"]'); await waitModal("hello, owner");
    ok(/My listings/i.test(await modalText()) && /My orders/i.test(await modalText()) && !/Admin/.test(await js("[...document.querySelectorAll('#modal-root .modal-actions button')].map(b=>b.innerText).join('|')")), "buttons wrong for a normal user");
    await closeModal();
  });
  await T("N1", "Add a pet from the form; it appears under 'Your favorite hello'", async () => {
    await clickSel("[data-action='add-pet']"); await waitFor("!!document.querySelector('#pet-form')");
    await fill("#pet-form input[name=name]", "Tom & Jerry"); await fill("#pet-form select[name=species]", "DOG"); await fill("#pet-form input[name=breed]", "Beagle"); await fill("#pet-form input[name=weightKg]", "9.5");
    await submit("#pet-form"); await waitToast("family"); await waitFor("document.querySelectorAll('#pets-dashboard [data-pet]').length===1");
    ok(await js("document.querySelector('.toast').textContent.includes('Tom & Jerry')"), "toast shows escaped HTML");
  });
  await T("N2", "Pet form: birth date drop-downs (no future years, future dates refused inline)", async () => {
    await clickSel("[data-action='add-pet']"); await waitFor("!!document.querySelector('#pet-form')");
    const years = await js("[...document.querySelectorAll('#pet-form select[name=birthYear] option')].map(o=>+o.value).filter(Boolean)");
    ok(Math.max(...years) === new Date().getFullYear(), "year list should end at the current year");
    const next = new Date().getFullYear();
    await fill("#pet-form [name=name]", "Date Tester"); await fill("#pet-form [name=species]", "DOG");
    await fill("#pet-form select[name=birthYear]", String(next)); await fill("#pet-form select[name=birthMonth]", "12"); await fill("#pet-form select[name=birthDay]", "31");
    await submit("#pet-form");
    ok(/future/i.test(await text("#err-birthYear")) || new Date().getMonth() === 11 && new Date().getDate() === 31, "a future date was accepted");
    await fill("#pet-form select[name=birthYear]", String(next - 2)); await fill("#pet-form select[name=birthMonth]", "3"); await fill("#pet-form select[name=birthDay]", "15");
    ok((await text("#err-birthYear")) === "", "the error should disappear when the date is fixed");
    await shot("shot-pet-form"); await closeModal();
  });
    await T("N3", "Pet profile: save vaccination, allergy and notes; reminders add / done / delete", async () => {
    await clickSel("#pets-dashboard [data-pet]"); await waitFor("!!document.querySelector('#health-record-form')");
    await fill("#health-record-form textarea[name=vaccinations]", "Rabies, 2026-03-01, 2027-03-01"); await fill("#health-record-form input[name=allergies]", "chicken, dust");
    await fill("#health-record-form textarea[name=medicalNotes]", "Sensitive stomach"); await submit("#health-record-form"); await waitToast("health record saved");
    await waitFor("document.querySelector('#health-record-form input[name=allergies]').value==='chicken, dust'", 8000, "saved allergies after reopen");
    await waitFor("/Vaccine due: Rabies/.test(document.querySelector('#modal-root .modal').innerText)", 8000, "auto reminder from 'next due'");
    await fill("#reminder-form input[name=title]", "Annual checkup"); await fill("#reminder-form input[name=date]", new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10)); await submit("#reminder-form");
    await waitFor("/Annual checkup/.test(document.querySelector('#modal-root .modal').innerText)");
    await clickSel("[data-reminder]"); await sleep(600); ok(await js("document.querySelector('[data-reminder]').checked"), "tick not kept");
    await clickSel("[data-del-reminder]"); await waitFor("!/Annual checkup/.test(document.querySelector('#modal-root .modal').innerText)", 8000, "reminder deleted");
  });
  await T("N4", "Pet profile: PDF download link returns a real PDF", async () => {
    const r = await js(`(async()=>{const href=document.querySelector('#modal-root a[href$="/export"]').getAttribute('href');const res=await fetch(href);const b=new Uint8Array(await res.arrayBuffer());return {status:res.status,type:res.headers.get('content-type'),head:String.fromCharCode(...b.slice(0,5)),size:b.length}})()`);
    ok(r.status === 200 && r.type === "application/pdf" && r.head === "%PDF-" && r.size > 800, JSON.stringify(r));
  });
  await T("N5", "Rehome a pet: separate form, inline validation, photo, submit for review (private pet untouched)", async () => {
    ok(!(await exists("#adopt-out")), "the old 'Find a new home' button must be gone from the private profile");
    await clickSel("#open-rehome"); await waitFor("!!document.querySelector('#rehome-form')");
    await submit("#rehome-form");
    ok(/name/i.test(await text("#err-name")) && /photo/i.test(await text("#err-photos")) && /confirm/i.test(await text("#err-consent")), "empty submit should show inline errors");
    const r = { name: "Tom & Jerry", species: "DOG", sex: "MALE", breed: "Beagle", birthYear: String(new Date().getFullYear() - 2), birthMonth: "3", neutered: "YES", vaccinated: "YES", title: "Tom is looking for a family", story: "Tom is a calm, friendly beagle who loves walks and cuddles. He gets on well with children.", city: "Colombo", contactPhone: "071 906 2507" };
    for (const [k, v] of Object.entries(r)) await fill(`#rehome-form [name=${k}]`, v);
    await fill("#rehome-form [name=story]", "Sell: Rs. 5000 please. Tom is a calm, friendly beagle who loves walks and cuddles."); await submit("#rehome-form");
    ok(/prices/i.test(await text("#err-story")), "price in the story should be refused inline");
    await fill("#rehome-form [name=story]", r.story);
    await setFile("#rehome-form input[name=photos]", await makePhoto("rehome.jpg", "#aa7744"));
    await waitFor("document.querySelectorAll('#rehome-form .photo-thumb').length===1", 6000, "photo thumbnail");
    await js("document.querySelector('#rehome-form [name=consent]').click();1");
    await submit("#rehome-form"); await waitModal("waiting for review", 12000);
    ok(/Tom & Jerry/.test(await modalText()), "the listing should be shown in My listings"); await closeModal();
  });
    await T("N6", "Normal user cannot see the Admin button", async () => { await clickSel('[data-action="account"]'); await waitModal("hello"); ok(!(await exists("#admin-button")), "Admin button visible to owner"); await closeModal();
    await go(`${SITE}/#admin`, 2000); ok(!(await modalOpen()), "/#admin opened the admin panel for a normal user"); });
  await T("O1", "Admin: signing in opens the dashboard → Adoption → approve the listing → it appears in Adoption", async () => {
    await uiSignOut(); await uiSignIn(E.email, pw, E.first);
    await waitFor("location.pathname.startsWith('/admin')", 10000, "staff are taken to /admin after signing in");
    await go(`${SITE}/admin/adoption`, 1500);
    await waitFor("/Tom & Jerry/.test(document.body.innerText)", 8000, "pending listing in the queue");
    ok(await js("(()=>{const c=[...document.querySelectorAll('[data-listing]')].find(c=>c.innerText.includes('Tom & Jerry'));return !!c&&!!c.querySelector('.adm-photos img')&&/071|\\+94/.test(c.innerText)})()"), "the review card should show the photos and the contact phone");
    await js("[...document.querySelectorAll('[data-listing]')].find(c=>c.innerText.includes('Tom & Jerry')).querySelector('[data-decision=approve]').click();1");
    await waitFor("(()=>{const c=[...document.querySelectorAll('[data-listing]')].find(c=>c.innerText.includes('Tom & Jerry'));return !!c&&!!c.querySelector('[data-decision=unpublish]')})()", 10000, "listing moves to Live listings");
    await go(SITE, 1500); await waitFor("/Tom & Jerry/.test(document.querySelector('#adoption-grid').innerText)", 8000, "Tom & Jerry card on home page");
  });
    const clickIn = async (scope, text) => ok(await js(`(()=>{const b=[...document.querySelectorAll(${q(scope)})].find(x=>x.innerText.trim()===${q(text)});if(!b)return false;b.click();return true})()`), `button not found: ${text}`);
    await T("O2", "Admin: add a care center (open 24 hours) in /admin/care-centers → found by city search", async () => {
    await go(`${SITE}/admin/care-centers`, 2000); await clickIn("button", "Add a care center"); await waitFor("!!document.querySelector('form[aria-label=\"Add a care center\"]')");
    const f = { name: "QA Kurunegala Pet Clinic", address: "12 Test Road, Kurunegala", city: "Kurunegala", phone: "+94 37 000 0000", services: "Check-ups", latitude: "7.4863", longitude: "80.3647" };
    for (const [k, v] of Object.entries(f)) await fill(`form[aria-label="Add a care center"] [name=${k}]`, v);
    // every day: tick "Open 24 hours" (the time boxes switch off)
    await js("document.querySelectorAll('.adm-day').forEach(r=>r.querySelectorAll('input[type=checkbox]')[1].click());1");
    await submit('form[aria-label="Add a care center"]'); await waitFor("/QA Kurunegala Pet Clinic/.test(document.body.innerText) && !document.querySelector('form[aria-label=\"Add a care center\"]')", 10000, "the new care center in the list");
    await go(SITE, 1000); await fill("#location-input", "Kurunegala"); await submit("#care-search"); await waitFor("document.querySelectorAll('.care-card').length===1", 10000);
    ok(/QA Kurunegala Pet Clinic/.test(await modalText()) && /Open 24 hours/.test(await modalText()), "clinic or open status missing"); await closeModal();
  });
  await T("O3", "Admin: write and publish an article with a cover image in /admin/articles", async () => {
    await go(`${SITE}/admin/articles`, 2000); await clickIn("button", "Write an article"); await waitFor("!!document.querySelector('form[aria-label=\"Write an article\"]')");
    const F = 'form[aria-label="Write an article"]';
    await fill(`${F} [name=title]`, "QA test article about hydration"); await fill(`${F} [name=category]`, "WELLBEING"); await fill(`${F} [name=summary]`, "A short test summary for the article.");
    await fill(`${F} [name=body]`, "Fresh water should always be available.\n\n## Why it matters\n- Dogs lose water by panting.\n- Cats may drink less than they need.\n\nAsk your vet if you are unsure."); await setFile(`${F} input[type=file]`, await makePhoto("cover.jpg")); await waitFor("!!document.querySelector('form[aria-label=\"Write an article\"] .adm-photos img')", 10000, "cover preview");
    await fill(`${F} [name=coverImageAlt]`, "A happy beagle"); await clickIn(`${F} button`, "Publish now");
    await waitFor("[...document.querySelectorAll('table a')].some(a=>/hydration/.test(a.innerText))", 10000, "published article link in the list"); const href = await js("[...document.querySelectorAll('table a')].find(a=>/hydration/.test(a.innerText)).getAttribute('href')");
    await go(SITE + href, 1500); ok(/hydration/i.test(await text("h1")) && (await exists(".article-cover")), "published article page broken");
    ok(/^\/media\/[0-9a-f-]{36}\.webp$/.test(await js("document.querySelector('.article-cover').getAttribute('src')")) && (await js("document.querySelector('.article-cover').naturalWidth")) > 0, "uploaded cover photo is not shown");
  });
  await T("CT2", "Admin panel lists the visitor message and 'Mark as done' removes it", async () => {
    await go(`${SITE}/admin/messages`, 2000); await waitFor(`/UI Tester/.test(document.body.innerText)`, 8000, "the visitor message");
    await clickSel("[data-resolve]"); await waitFor("!/UI Tester/.test(document.body.innerText)", 8000, "message to disappear");
  });
  await T("O5", "Admin: add a shop product in /admin/products → it is in the product list (LKR price)", async () => {
    await go(`${SITE}/admin/products`, 2000); await clickIn("button", "Add a product"); await waitFor("!!document.querySelector('form[aria-label=\"Add a product\"]')");
    const F = 'form[aria-label="Add a product"]';
    await fill(`${F} [name=name]`, "QA test chew toy"); await fill(`${F} [name=description]`, "A sturdy rubber chew toy used by the automatic test."); await fill(`${F} [name=category]`, "Toys"); await fill(`${F} [name=price]`, "1234.50"); await fill(`${F} [name=stock]`, "7");
    await js(`[...document.querySelectorAll('${F} label')].find(l=>/^dog$/i.test(l.innerText.trim())).querySelector('input').click();1`); await submit(F);
    await waitFor("/QA test chew toy/.test(document.body.innerText) && !document.querySelector('form[aria-label=\"Add a product\"]')", 10000, "the new product in the table");
    const list = await js("fetch('/api/products').then(r=>r.json())"); const item = list.data.find((x) => x.name === "QA test chew toy");
    ok(item && item.priceMinor === 123450 && item.currency === "LKR" && item.stockQuantity === 7 && item.suitableFor.includes("DOG"), JSON.stringify(item));
  });
    await T("P1", "Adopter sends an inquiry from the Ask-about form", async () => {
    await go(SITE, 1200); await uiSignOut(); await uiSignIn(B.email, pw, B.first); await go(SITE, 1500);
    ok((await js("fetch('/api/admin/listings').then(r=>r.status)")) === 403, "a normal user could open the admin review queue");
    ok((await js("fetch('/api/admin/providers',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.status)")) === 403, "a normal user could call the admin providers API");
    const idx = await js(`pets_idx=(()=>{const cards=[...document.querySelectorAll('#adoption-grid .pet-card')];const i=cards.findIndex(c=>/Tom & Jerry/.test(c.innerText));return i})()`); ok(idx >= 0, "Tom & Jerry card not on page");
    await js(`document.querySelectorAll('#adoption-grid .pet-card')[${idx}].querySelector('[data-inquire]').click();1`); await waitFor("!!document.querySelector('#inquiry-form')");
    await fill("#inquiry-form textarea[name=message]", "Hello! We have a garden and two kids who would adore Tom."); await submit("#inquiry-form"); await waitToast("sent to");
  });
  await T("P2", "Owner receives an email + notification and sees the inquiry", async () => {
    let list = [];
    for (let i = 0; i < 20 && !list.length; i++) { list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${A.email}" subject:"would like to adopt"`)}`)).json()).messages ?? []; if (!list.length) await sleep(500); }
    ok(list.length >= 1, "no 'would like to adopt' email for the owner");
    await uiSignOut(); await uiSignIn(A.email, pw, A.first);
    await clickSel('[data-action="account"]'); await waitFor("/new notification/i.test(document.querySelector('#notif-summary')?.innerText||'')", 8000, "notification count");
    await clickSel("#inbox-button"); await waitFor("/garden and two kids/.test(document.querySelector('#inbox-list')?.innerText||'')", 8000, "inquiry text in inbox");
  });
  await T("P3", "Owner confirms adoption (2 taps) → pet moves to the adopter", async () => {
    await clickSel("[data-adopted]"); await sleep(300); ok(/confirm/i.test(await text("[data-adopted]")), "no confirm step");
    await clickSel("[data-adopted]"); await waitToast("lives in");
    await go(SITE, 1500); await waitFor("document.querySelectorAll('#pets-dashboard [data-pet]').length===1", 6000, "the owner keeps their own private pet");
    await uiSignOut(); await uiSignIn(B.email, pw, B.first); await waitFor("document.querySelectorAll('#pets-dashboard [data-pet]').length===1", 8000, "the adopted pet is now a normal pet of the adopter");
    await clickSel("#pets-dashboard [data-pet]"); await waitFor("!!document.querySelector('#health-record-form')"); ok(/Tom & Jerry/.test(await modalText()), "adopted pet profile missing"); await closeModal();
  });
    await T("Q1", "Checkout: signed-in form → order created → handed to PayHere", async () => {
    await go(SITE, 1000); await js("localStorage.removeItem('dodoo-cart');1"); await go(SITE, 1200);
    await clickSel("[data-product='0']"); await clickSel('[data-action="cart"]'); await waitModal("little finds"); await clickSel("#checkout-button"); await waitFor("!!document.querySelector('#checkout-form')");
    for (const [k, v] of Object.entries({ firstName: "Bimal", lastName: "Perera", phone: "071 906 2507", address: "5 Lake Road", city: "Kandy" })) await fill(`#checkout-form [name=${k}]`, v);
    await js("const d=document.querySelector('#checkout-form [name=district]');d.value='Kandy';d.dispatchEvent(new Event('change',{bubbles:true}));1");
    navRequests.length = 0; await submit("#checkout-form"); await waitFor(`location.hostname.includes('payhere')||false`, 12000, "browser sent to PayHere").catch(() => {});
    await sleep(1500); ok(navRequests.some((u) => /payhere\.lk/.test(u)), `no PayHere navigation. navigations: ${navRequests.join(" , ").slice(0, 160)}`);
    const orders = psql(`SELECT count(*)||':'||max(o.status) FROM "Order" o JOIN "User" u ON u.id=o."userId" WHERE u.email='${B.email}'`); ok(/^1:PENDING/.test(orders), `orders: ${orders}`);
  });
  await T("Q2", "My orders lists the pending order; sign out works", async () => {
    await go(SITE, 1200); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#orders-button')"); await clickSel("#orders-button"); await waitFor("!!document.querySelector('.unpaid-group')", 8000, "the Unpaid / cancelled group"); await js("document.querySelectorAll('.unpaid-group').forEach(d=>d.open=true);1"); await waitFor("/waiting for payment/i.test(document.querySelector('#orders-list')?.innerText||'') && /Not paid\\. Nothing was charged by Dodoo/i.test(document.querySelector('#orders-list')?.innerText||'')");
    await closeModal(); await uiSignOut();
  });
}

// ================================================================ PA: pets, adoption, rehome, payment return, admin orders
// node --experimental-websocket qa/ui-test.mjs <outDir> pa      (needs the QA server on :3100 built with APP_URL=http://localhost:3100)
async function petsAdoptionFlows() {
  const pw = "Passw0rd!UiQa1";
  const U1 = { name: "Pets Owner", email: `qa-pa-owner-${RUN}@example.test`, first: "Pets" };
  const U2 = { name: "Buyer Adopter", email: `qa-pa-buyer-${RUN}@example.test`, first: "Buyer" };
  const AD = { name: "Admin Pa", email: `qa-pa-admin-${RUN}@example.test`, first: "Admin" };
  const QA_DB = "postgresql://dodoo:dodoo_local_only@localhost:5433/dodoo_qa?schema=public";
  const simulate = (orderId, status = "2") => execFileSync("node", ["scripts/simulate-payhere-notify.mjs", orderId, status], { encoding: "utf8", env: { ...process.env, PAYHERE_MERCHANT_ID: "1200001", PAYHERE_MERCHANT_SECRET: "qa-made-up-merchant-secret", DATABASE_URL: QA_DB, BASE_URL: SITE } });
  const hook = () => js("(()=>{window.__reqs=[];if(!window.__fetchHooked){window.__fetchHooked=true;const orig=window.fetch;window.fetch=(u,o)=>{window.__reqs.push(((o&&o.method)||'GET')+' '+u);return orig(u,o)}}return 1})()");
  const reqs = (re) => js(`window.__reqs.filter(r=>${re}.test(r)).length`);
  const photo = (n, c) => makePhoto(n, c);
  const markCard = async (name) => { await js("document.querySelectorAll('[data-pa-target]').forEach(e=>e.removeAttribute('data-pa-target'));1"); ok(await js(`(()=>{const c=[...document.querySelectorAll('[data-listing]')].find(c=>c.innerText.includes(${q(name)}));if(!c)return false;c.setAttribute('data-pa-target','1');return true})()`), `no admin card for ${name}`); };
  const noBrokenImages = () => js("[...document.images].filter(i=>i.complete&&i.naturalWidth===0).length");

  await T("PA0", "Set up: three accounts (owner, buyer, admin) and a shop product", async () => {
    psql(`DELETE FROM "RateLimit"`); // QA database only: earlier runs used the same fake IP addresses
    for (const u of [U1, U2, AD]) await uiSignUp(u.name, u.email, pw);
    psql(`UPDATE "User" SET role='ADMIN' WHERE email='${AD.email}'`);
    psql(`INSERT INTO "Product" (id, slug, name, description, category, currency, "priceMinor", "stockQuantity", "isPublished", "updatedAt") VALUES ('qa-pa-prod-${RUN}','qa-pa-prod-${RUN}','PA Chew Toy','Used by the PA tests','Toys','LKR',150000,50,true,now())`);
  });

  // ---------------- A: private pets (form validation, photos, edit, archive)
  await T("PA1", "Add-pet form: empty submit shows inline errors, focuses the first field, sends no request", async () => {
    await uiSignIn(U1.email, pw, U1.first); await go(SITE, 1500);
    await clickSel("[data-action='add-pet']"); await waitFor("!!document.querySelector('#pet-form')"); await hook();
    await submit("#pet-form");
    ok(/name/i.test(await text("#err-name")) && /species/i.test(await text("#err-species")), "inline errors missing");
    ok((await js("document.activeElement && document.activeElement.name")) === "name", "first invalid field should have focus");
    ok((await js("document.querySelector('#pet-form [name=name]').getAttribute('aria-invalid')")) === "true", "aria-invalid missing");
    ok((await reqs("/POST \\/api\\/pets/")) === 0, "a request was sent while the form was invalid");
    await fill("#pet-form [name=name]", "Milo"); await fill("#pet-form [name=species]", "DOG"); await fill("#pet-form [name=weightKg]", "abc"); await submit("#pet-form");
    ok(/number/i.test(await text("#err-weightKg")), "weight 'abc' should be refused inline");
    await fill("#pet-form [name=weightKg]", "601"); await submit("#pet-form"); ok(/500/.test(await text("#err-weightKg")), "weight 601 should be refused inline");
    await fill("#pet-form [name=weightKg]", "12.5"); ok((await text("#err-weightKg")) === "", "error should clear when the field is edited");
    await shot("PA1-pet-form-errors"); await closeModal();
  });
  await T("PA2", "Add a pet with 2 photos (preview, counter), see it with its photo on the dashboard", async () => {
    await clickSel("[data-action='add-pet']"); await waitFor("!!document.querySelector('#pet-form')");
    await fill("#pet-form [name=name]", "Milo"); await fill("#pet-form [name=species]", "DOG"); await fill("#pet-form [name=breed]", "Beagle"); await fill("#pet-form [name=weightKg]", "12.5");
    await setFiles("#pet-form input[name=photos]", [await photo("pa-a.jpg", "#77aa55"), await photo("pa-b.jpg", "#5577aa")]);
    await waitFor("document.querySelectorAll('#pet-form .photo-thumb').length===2", 6000, "two previews");
    ok(/2 \/ 5/.test(await text("#pet-form .photo-count")), "photo counter should read 2 / 5");
    await shot("PA2-pet-form-photos");
    await submit("#pet-form"); await waitToast("family", 15000); await waitFor("document.querySelectorAll('#pets-dashboard [data-pet]').length===1");
    await waitFor("(()=>{const i=document.querySelector('#pets-dashboard [data-pet] img');return i&&i.complete&&i.naturalWidth>0})()", 8000, "pet photo on the dashboard");
    ok((await psql(`SELECT cardinality("photoKeys") FROM "Pet" p JOIN "User" u ON u.id=p."ownerId" WHERE u.email='${U1.email}' AND p.name='Milo'`)) === "2", "two photos should be saved");
  });
  await T("PA3", "Edit the details of a pet (all fields) from its profile", async () => {
    await clickSel("#pets-dashboard [data-pet]"); await waitFor("!!document.querySelector('#pet-details-form')");
    await fill("#pet-details-form [name=name]", ""); await submit("#pet-details-form"); ok(/name/i.test(await text("#pet-details-form #err-name")), "empty name should be refused");
    await fill("#pet-details-form [name=name]", "Milo II"); await fill("#pet-details-form [name=sex]", "MALE"); await fill("#pet-details-form [name=breed]", "Beagle mix"); await fill("#pet-details-form [name=weightKg]", "13");
    await fill("#pet-details-form [name=birthYear]", String(new Date().getFullYear() - 3)); await fill("#pet-details-form [name=birthMonth]", "5"); await fill("#pet-details-form [name=birthDay]", "9");
    await fill("#pet-details-form [name=description]", "Loves tennis balls"); await submit("#pet-details-form"); await waitToast("saved"); await sleep(1500); // the profile re-opens with the saved values
    await waitFor("!!document.querySelector('#pet-details-form')"); ok((await js("document.querySelector('#pet-details-form [name=name]').value")) === "Milo II", "name not saved");
    await closeModal(); await waitFor("/Milo II/.test(document.querySelector('#pets-dashboard').innerText)", 6000, "new name on the dashboard");
  });
  await T("PA4", "Remove one photo of the pet (two taps)", async () => {
    await clickSel("#pets-dashboard [data-pet]"); await waitFor("document.querySelectorAll('.photo-manager .photo-thumb').length===2");
    await clickSel(".photo-manager .photo-remove"); await sleep(300); ok(await js("!!document.querySelector('.photo-manager .photo-remove.confirm')"), "first tap should only ask for confirmation");
    await clickSel(".photo-manager .photo-remove"); await waitFor("document.querySelectorAll('.photo-manager .photo-thumb').length===1", 8000, "one photo left");
    ok((await psql(`SELECT cardinality("photoKeys") FROM "Pet" p JOIN "User" u ON u.id=p."ownerId" WHERE u.email='${U1.email}' AND p.name='Milo II'`)) === "1", "database should have 1 photo");
    await closeModal();
  });
  await T("PA5", "Archive the pet (two taps): it leaves My pets", async () => {
    await clickSel("#pets-dashboard [data-pet]"); await waitFor("!!document.querySelector('#archive-pet')");
    await clickSel("#archive-pet"); await sleep(300); ok(/again/i.test(await text("#archive-pet")), "no confirm step"); await clickSel("#archive-pet");
    await waitToast("archived"); await waitFor("document.querySelectorAll('#pets-dashboard [data-pet]').length===0", 8000, "pet gone from My pets");
  });

  // ---------------- B: Rehome a pet
  await T("PA6", "Signed-out 'Rehome a pet' asks to sign in and returns to the form", async () => {
    await uiSignOut(); await go(SITE, 1500);
    await clickSel("[data-action='rehome']"); await waitModal("sign in first");
    await fill("#account-form input[name=email]", U1.email); await fill("#account-form input[name=password]", pw); await newIp(); await submit("#account-form");
    await waitFor("!!document.querySelector('#rehome-form')", 12000, "rehome form after sign-in");
  });
  await T("PA7", "Rehome: valid submit with photo; the animal is NOT in My pets; status visible in My listings", async () => {
    const v = { name: "Pabruno", species: "DOG", sex: "MALE", breed: "Mixed", weightKg: "11", birthYear: String(new Date().getFullYear() - 2), birthMonth: "4", neutered: "YES", vaccinated: "UNSURE", title: "Pabruno needs a loving family", story: "Pabruno is a gentle young dog who loves long walks and gets on well with children and other dogs.", city: "Colombo", contactPhone: "071 906 2507" };
    for (const [k, x] of Object.entries(v)) await fill(`#rehome-form [name=${k}]`, x);
    await setFile("#rehome-form input[name=photos]", await photo("pa-rehome.jpg", "#aa8855")); await waitFor("document.querySelectorAll('#rehome-form .photo-thumb').length===1");
    await js("document.querySelector('#rehome-form [name=consent]').click();1"); await shot("PA7-rehome-form");
    await submit("#rehome-form"); await waitModal("waiting for review", 15000); await shot("PA7-my-listings"); await closeModal();
    await waitFor("document.querySelectorAll('#pets-dashboard [data-pet]').length===0", 6000, "Pabruno must not appear in My pets");
  });
  await T("PA8", "Admin dashboard: reject needs a reason (inline, no request); then reject with a reason; owner sees why", async () => {
    await uiSignOut(); await uiSignIn(AD.email, pw, AD.first);
    await waitFor("location.pathname.startsWith('/admin')", 10000, "staff are taken to /admin after signing in");
    await go(`${SITE}/admin/adoption`, 1500); await hook();
    await waitFor("/Pabruno/.test(document.body.innerText)", 8000, "Pabruno in the queue"); await markCard("Pabruno");
    await clickSel("[data-pa-target] [data-decision='reject']");
    ok(/reason/i.test(await text("[data-pa-target] .adm-err")), "an empty reason should be refused inline");
    ok((await js("window.__reqs.filter(r=>r.startsWith('POST')).length")) === 0, "no request may be sent without a reason");
    await fill("[data-pa-target] input", "Please add a clearer photo of Pabruno."); await clickSel("[data-pa-target] [data-decision='reject']");
    await waitFor("!/Pabruno/.test(document.querySelector('main').innerText)", 10000, "the rejected listing leaves the page");
    await uiSignOut(); await uiSignIn(U1.email, pw, U1.first);
    await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#inbox-button')"); await clickSel("#inbox-button");
    await waitFor("/clearer photo/.test(document.querySelector('#inbox-list')?.innerText||'')", 8000, "the owner sees the reason");
  });
    await T("PA9", "Owner fixes and resubmits; admin approves in the dashboard; the card shows its real photo", async () => {
    await clickText("Edit & resubmit", "document.querySelector('#modal-root')"); await waitFor("!!document.querySelector('#rehome-form')");
    await fill("#rehome-form [name=story]", "Pabruno is a gentle young dog who loves long walks, gets on well with children, and has a brand new photo."); await submit("#rehome-form"); await waitToast("review", 12000);
    await waitModal("waiting for review", 12000); await closeModal();
    await uiSignOut(); await uiSignIn(AD.email, pw, AD.first); await go(`${SITE}/admin/adoption`, 1500);
    await waitFor("/Pabruno/.test(document.body.innerText)", 8000); await markCard("Pabruno"); await clickSel("[data-pa-target] [data-decision='approve']");
    await waitFor("(()=>{const c=[...document.querySelectorAll('[data-listing]')].find(c=>c.innerText.includes('Pabruno'));return !!c&&!!c.querySelector('[data-decision=unpublish]')})()", 10000, "Pabruno under Live listings");
    await go(SITE, 1500); await waitFor("(()=>{const c=[...document.querySelectorAll('#adoption-grid .pet-card')].find(c=>/Pabruno/.test(c.innerText));const i=c&&c.querySelector('img');return !!i&&i.complete&&i.naturalWidth>0})()", 10000, "Pabruno card with a real photo");
    ok((await noBrokenImages()) === 0, "broken images on the home page");
  });
    await T("PA10", "Adoption detail dialog at 390 px: gallery, story, Ask button; no sideways scrolling", async () => {
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await go(SITE, 1500); ok((await js("document.documentElement.scrollWidth <= window.innerWidth + 1")) === true, "sideways scroll on the home page at 390 px");
    await js("[...document.querySelectorAll('#adoption-grid .pet-card')].find(c=>/Pabruno/.test(c.innerText)).querySelector('.pet-name').click();1");
    await waitFor("!!document.querySelector('#modal-root .gallery-main')", 6000, "detail gallery"); await shot("PA10-detail-390");
    ok(/long walks/.test(await modalText()) && (await exists("#detail-ask")), "story or Ask button missing");
    ok(!/719062507|71 906|ownerId|@example\.test/.test(await modalText()), "private data (phone/email) visible to visitors");
    ok((await js("document.documentElement.scrollWidth <= window.innerWidth + 1")) === true, "sideways scroll with the dialog open");
    await clickSel("#detail-ask"); await waitModal("sign in|ask about pabruno", 6000); await closeModal();
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  });

  // ---------------- C: the payment return and the order screens
  const orderIds = {};
  const place = async (label) => {
    const r = await js(`fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:[{productId:'qa-pa-prod-${RUN}',quantity:1}],shipping:{firstName:'Bimal',lastName:'Perera',phone:'071 906 2507',address:'5 Lake Road',district:'Kandy',city:'Kandy'}})}).then(r=>r.json())`);
    ok(r.data && r.data.orderId, `could not place order: ${JSON.stringify(r)}`); orderIds[label] = r.data.orderId; return r.data.orderId;
  };
  const setCart = () => js("localStorage.setItem('dodoo-cart', JSON.stringify([{key:'x',name:'Bag item',priceMinor:100,currency:'LKR',qty:1}]));1");
  const cartLines = () => js("JSON.parse(localStorage.getItem('dodoo-cart')||'[]').length");
  await T("PA11", "Return from PayHere with an EMPTY localStorage: paid order shows Paid, empties the bag, cleans the URL", async () => {
    await uiSignOut(); await uiSignIn(U2.email, pw, U2.first);
    const id = await place("paid"); simulate(id, "2");
    await js("localStorage.clear();1"); await setCart();
    await go(`${SITE}/?order=${id}`, 800);
    await waitFor("document.querySelector('#payment-state')?.dataset.state==='paid'", 20000, "Paid message");
    ok(!/[?&]order(_id)?=/.test(await js("location.search")), "order parameter should be removed from the address bar");
    ok((await cartLines()) === 0, "the bag should be emptied once the order is paid"); await shot("PA11-paid"); await closeModal();
  });
  await T("PA12", "A failed payment keeps the bag and says so", async () => {
    const id = await place("failed"); simulate(id, "-2"); await setCart();
    await go(`${SITE}/?order=${id}`, 800);
    await waitFor("document.querySelector('#payment-state')?.dataset.state==='failed'", 20000, "failed message");
    ok(/bag is still here/i.test(await modalText()), "should say the bag is still here"); ok((await cartLines()) === 1, "the bag must be kept"); ok(!/[?&]order=/.test(await js("location.search")), "order parameter should be removed"); await closeModal();
    await go(`${SITE}/?order=cancelled`, 800); await waitToast("cancelled"); ok(!/order=/.test(await js("location.search")), "?order=cancelled should be removed");
  });
  await T("PA13", "Signed-out return asks to sign in, keeps the parameter, then shows the status", async () => {
    const id = orderIds.paid; await uiSignOut();
    await go(`${SITE}/?order=${id}`, 1200); await waitModal("sign in to see your order status", 8000);
    ok(/order=/.test(await js("location.search")), "the parameter must stay until the user signs in");
    await fill("#account-form input[name=email]", U2.email); await fill("#account-form input[name=password]", pw); await newIp(); await submit("#account-form");
    await waitFor("document.querySelector('#payment-state')?.dataset.state==='paid'", 20000, "Paid after sign-in"); ok(!/order=/.test(await js("location.search")), "parameter should be removed after handling"); await closeModal();
  });
  await T("PA14", "A different signed-in user cannot see someone else's order status", async () => {
    await uiSignOut(); await uiSignIn(U1.email, pw, U1.first);
    await go(`${SITE}/?order=${orderIds.paid}`, 800); await waitFor("document.querySelector('#payment-state')?.dataset.state==='missing'", 15000, "not found message"); await closeModal();
  });
  await T("PA15", "My orders: plain-language status; unpaid says nothing will be sent; paid shows the address", async () => {
    await uiSignOut(); await uiSignIn(U2.email, pw, U2.first); const pending = await place("pending");
    await go(SITE, 800); await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#orders-button')"); await clickSel("#orders-button"); await waitFor("document.querySelectorAll('#orders-list .inbox-item').length>=3", 8000);
    ok(await exists('#orders-list .unpaid-group summary'), 'unpaid orders should be in a collapsed Unpaid / cancelled group');
    await js("document.querySelectorAll('.unpaid-group').forEach(d=>d.open=true);1");
    const t = await text("#orders-list");
    ok(/waiting for payment/i.test(t) && /Not paid\. Nothing was charged by Dodoo/.test(t), "pending text wrong: " + t.replace(/\s+/g, " ").slice(0, 300));
    ok(/paid/i.test(t) && /5 Lake Road/.test(t) && /\+94719062507/.test(t), "paid order should show the address and phone"); await shot("PA15-my-orders"); await closeModal(); return pending;
  });
  await T("PA16", "Dashboard order page: only valid actions per status (an unpaid order offers no Ship), red note for stock problems, ship needs courier + tracking", async () => {
    await uiSignOut(); await uiSignIn(AD.email, pw, AD.first);
    const open = async (id) => { await go(`${SITE}/admin/orders/${id}`, 1200); await waitFor("!!document.querySelector('main h1')", 8000); };
    const moves = () => js("[...document.querySelectorAll('[data-move]')].map(b=>b.dataset.move)");
    await open(orderIds.pending);
    const pm = await moves();
    ok(!pm.includes("SHIPPED") && !pm.includes("PROCESSING") && !pm.includes("DELIVERED") && pm.includes("CANCELLED"), "an unpaid order must offer only Cancel: " + pm.join(","));
    await open(orderIds.paid);
    const m1 = await moves(); ok(m1.includes("PROCESSING") && !m1.includes("SHIPPED"), "a paid order offers Start packing, not Ship: " + m1.join(","));
    psql(`UPDATE "Order" SET "attentionNote"='Paid but out of stock: PA Chew Toy. Contact the customer or refund.' WHERE id='${orderIds.paid}'`);
    await open(orderIds.paid); ok(/out of stock/.test(await text(".adm-attn")), "the attention note should be visible in red on the order page");
    await clickSel("[data-move='PROCESSING']"); await waitFor("!!document.querySelector(\"[data-move='SHIPPED']\")", 10000, "Ship offered after packing");
    ok(!(await exists(".adm-attn")), "the note should be cleared by moving the order on");
    await clickSel("[data-move='SHIPPED']"); await waitFor("!!document.querySelector('form[aria-label=\"Ship this order\"]')");
    await submit('form[aria-label="Ship this order"]'); ok(/courier/i.test(await text("#err-carrier")), "courier is required inline");
    await fill("input[name=carrier]", "Domex"); await submit('form[aria-label="Ship this order"]'); ok(/tracking/i.test(await text("#err-tracking")), "tracking number is required inline");
    await fill("input[name=trackingNumber]", "DX1234567"); await submit('form[aria-label="Ship this order"]');
    await waitFor("!!document.querySelector(\"[data-move='DELIVERED']\")", 10000, "Delivered offered after shipping"); await shot("PA16-admin-order");
    await clickSel("[data-move='DELIVERED']"); await waitFor("/delivered/i.test(document.querySelector('h1').innerText)", 10000, "status delivered");
  });
    await T("PA17", "No console errors, exceptions or broken images across the PA flows", async () => {
    await go(SITE, 1500); ok((await noBrokenImages()) === 0, "broken images on /");
    // The 404 for another user's order id (PA14) is the expected, correct answer.
    const bad = problems.filter((p) => p.step.startsWith("PA") && !(/404/.test(p.text + p.kind) && /\/api\/orders\//.test(p.text)));
    ok(bad.length === 0, `${bad.length} browser problems: ${bad.slice(0, 3).map((p) => `${p.step}: ${p.kind} ${p.text}`).join(" | ")}`);
  });

  // ================================================================ PB: stock after payment, free delivery, the admin dashboard
  const PBLOW = `qa-pb-low-${RUN}`, PBOUT = `qa-pb-out-${RUN}`, PAPROD = `qa-pa-prod-${RUN}`;
  const cardIndex = (name) => js(`[...document.querySelectorAll('#product-grid .product-card')].findIndex(c=>c.innerText.includes(${q(name)}))`);
  const stockNow = (id) => Number(psql(`SELECT "stockQuantity" FROM "Product" WHERE id='${id}'`));
  await T("PB0", "Shop set-up: a normal product, one with 3 left, one sold out; every other product hidden", async () => {
    psql(`UPDATE "Product" SET "isPublished"=false WHERE id NOT LIKE 'qa-pa-prod-%'`);
    psql(`INSERT INTO "Product" (id, slug, name, description, category, currency, "priceMinor", "stockQuantity", "isPublished", "updatedAt") VALUES ('${PBLOW}','${PBLOW}','PB Low Treat','Only a few left','Food','LKR',90000,3,true,now()), ('${PBOUT}','${PBOUT}','PB Sold Out Bed','Gone for now','Beds','LKR',500000,0,true,now())`);
  });
  await T("PB1", "Product cards: 'Only 3 left' at low stock; a sold-out card cannot be added to the bag", async () => {
    await uiSignOut().catch(() => {}); await go(SITE, 1500);
    const low = await cardIndex("PB Low Treat"), out = await cardIndex("PB Sold Out Bed");
    ok(low >= 0 && out >= 0, "the new products should be on the page");
    ok(/Only 3 left/.test(await js(`document.querySelectorAll('#product-grid .product-card')[${low}].innerText`)), "low-stock note missing");
    ok(/Out of stock/.test(await js(`document.querySelectorAll('#product-grid .product-card')[${out}].innerText`)) && (await js(`document.querySelectorAll('#product-grid .product-card')[${out}].querySelector('.add-button').disabled`)), "the sold-out card should say so and have its Add button disabled");
    ok(!/Only \d+ left/.test(await js(`document.querySelectorAll('#product-grid .product-card')[${await cardIndex("PA Chew Toy")}].innerText`)), "a product with plenty of stock shows no note");
    // the bag is clamped to the stock
    await js("localStorage.clear();1"); await go(SITE, 1000);
    for (let i = 0; i < 5; i++) await js(`document.querySelectorAll('#product-grid .product-card')[${await cardIndex("PB Low Treat")}].querySelector('.add-button').click();1`);
    ok((await js("JSON.parse(localStorage.getItem('dodoo-cart')||'[]')[0].qty")) === 3, "the bag must not hold more than the 3 in stock");
  });
  await T("PB2", "Free delivery everywhere; pressing Pay and walking away changes no stock and keeps the bag", async () => {
    await uiSignIn(U2.email, pw, U2.first); await js("localStorage.clear();1"); await go(SITE, 1200);
    ok(JSON.parse(await js("document.querySelector('#dodoo-data').textContent")).appOrigin === SITE, "the page tells the browser which address the shop must be opened at (PayHere ties its secret to it)");
    const stockBefore = stockNow(PAPROD);
    await js(`document.querySelectorAll('#product-grid .product-card')[${await cardIndex("PA Chew Toy")}].querySelector('.add-button').click();1`);
    await clickSel('[data-action="cart"]'); await waitModal("little finds");
    ok(/Free delivery all over Sri Lanka/.test(await modalText()) && !/fee is added/i.test(await modalText()), "the bag should say delivery is free");
    await clickSel("#checkout-button"); await waitFor("!!document.querySelector('#checkout-form')");
    const t = await modalText();
    ok(/Delivery\s*Free/i.test(t.replace(/\n/g, " ")) && !/30 minutes/.test(t) && /stock is confirmed when your payment is received/i.test(t), "checkout should show free delivery and the new stock sentence: " + t.replace(/\s+/g, " ").slice(0, 160));
    for (const [k, v] of Object.entries({ firstName: "Bimal", lastName: "Perera", phone: "071 906 2507", address: "5 Lake Road", city: "Galle" })) await fill(`#checkout-form [name=${k}]`, v);
    await js("const d=document.querySelector('#checkout-form [name=district]');d.value='Galle';d.dispatchEvent(new Event('change',{bubbles:true}));1");
    navRequests.length = 0; await submit("#checkout-form"); await sleep(3000);
    ok(navRequests.some((u) => /payhere\.lk/.test(u)), "the browser should be sent to PayHere");
    const row = psql(`SELECT status||':'||"shippingMinor"||':'||"stockReserved" FROM "Order" o JOIN "User" u ON u.id=o."userId" WHERE u.email='${U2.email}' ORDER BY o."createdAt" DESC LIMIT 1`);
    ok(row === "PENDING:0:false", "the new order should be PENDING, shipping 0, nothing reserved: " + row);
    ok(stockNow(PAPROD) === stockBefore, "stock must be unchanged after pressing Pay without paying");
    await go(SITE, 1200);   // came back without paying (closed the PayHere tab)
    ok((await js("JSON.parse(localStorage.getItem('dodoo-cart')||'[]').length")) === 1, "the item must still be in the bag");
  });
  await T("PB3", "Checkout flags a bag line that just ran out; Pay stays off until it is fixed", async () => {
    await js("localStorage.clear();1"); await go(SITE, 1200);
    psql(`UPDATE "Product" SET "stockQuantity"=3 WHERE id='${PBLOW}'`);
    await js(`document.querySelectorAll('#product-grid .product-card')[${await cardIndex("PB Low Treat")}].querySelector('.add-button').click();1`);
    await js(`document.querySelectorAll('#product-grid .product-card')[${await cardIndex("PB Low Treat")}].querySelector('.add-button').click();1`);
    await clickSel('[data-action="cart"]'); await waitModal("little finds");
    psql(`UPDATE "Product" SET "stockQuantity"=1 WHERE id='${PBLOW}'`);            // someone else bought two while the bag was open
    await clickSel("#checkout-button"); await waitFor("!!document.querySelector('.bag-issues')", 8000, "the bag-check panel");
    ok(/only 1 left/i.test(await text(".bag-issues")) && (await js("document.querySelector('#checkout-form button[type=submit]').disabled")), "the line should be flagged and Pay disabled");
    await shot("PB3-bag-issue");
    await clickSel("[data-fix]"); await waitFor("!document.querySelector('.bag-issues') && !!document.querySelector('#checkout-form')", 8000, "fixed");
    ok(!(await js("document.querySelector('#checkout-form button[type=submit]').disabled")) && (await js("JSON.parse(localStorage.getItem('dodoo-cart'))[0].qty")) === 1, "after 'Use 1' Pay is enabled and the quantity is 1");
    psql(`UPDATE "Product" SET "stockQuantity"=3 WHERE id='${PBLOW}'`); await closeModal();
  });

  const noOverflow = () => js("document.documentElement.scrollWidth <= window.innerWidth + 1");
  await T("PB4", "Admin dashboard at 1280 px: sidebar, income cards, chart with a numbers table, every section opens", async () => {
    await uiSignOut(); await uiSignIn(AD.email, pw, AD.first);
    await go(`${SITE}/admin`, 1500);
    ok(await js("document.querySelectorAll('.adm-nav a').length>=7"), "sidebar links missing");
    ok(["income-today", "income-week", "income-month", "income-all"].every((k) => true) && (await js("['income-today','income-week','income-month','income-all'].every(k=>/LKR/.test(document.querySelector('[data-stat='+k+']')?.innerText||''))")), "income cards should show LKR amounts");
    ok(/Income = total of orders/.test(await text(".adm-sub")), "the income definition must be written on the page");
    ok((await js("document.querySelectorAll('.adm-chart svg rect').length")) === 30 && (await exists("details table")), "30-bar chart and a numbers table expected");
    ok(await noOverflow(), "sideways scroll on Overview at 1280");
    await shot("PB4-overview-1280");
    for (const [href, h1] of [["/admin/orders", /Orders/], ["/admin/products", /Products/], ["/admin/adoption", /Adoption/], ["/admin/messages", /Messages/], ["/admin/delivery", /Delivery/]]) {
      await go(`${SITE}${href}`, 1000); ok(h1.test(await text("main h1")) && (await noOverflow()), `${href} should open without sideways scroll`);
    }
    ok((await js("document.querySelector('.adm-nav a[aria-current=page]')?.innerText")) === "Delivery", "the current section should be marked in the nav");
  });
  await T("PB5", "Admin dashboard at 390 px: top tab bar scrolls inside itself, no sideways page scroll, 44 px buttons", async () => {
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    for (const href of ["/admin", "/admin/orders", "/admin/products", "/admin/adoption", "/admin/messages", "/admin/delivery", `/admin/orders/${orderIds.paid}`]) {
      await go(`${SITE}${href}`, 900); ok(await noOverflow(), `${href}: the page scrolls sideways at 390 px`);
      const small = await js("[...document.querySelectorAll('main button, main .adm-btn, .adm-nav a')].filter(e=>e.offsetParent!==null&&e.getBoundingClientRect().height<43.5).length");
      ok(small === 0, `${href}: ${small} buttons/links are shorter than 44 px`);
    }
    await go(`${SITE}/admin`, 900); ok((await js("getComputedStyle(document.querySelector('.adm-nav')).flexDirection")) === "row", "the nav should be a horizontal tab bar on a phone");
    await shot("PB5-overview-390"); await go(`${SITE}/admin/orders`, 900); await shot("PB5-orders-390");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  });
  await T("PB6", "Orders: real orders by default, unpaid under 'Unpaid', search and CSV link", async () => {
    await go(`${SITE}/admin/orders`, 1200);
    const body = await text("main");
    ok(body.includes(orderIds.paid.slice(-8).toUpperCase()) && !body.includes(orderIds.pending.slice(-8).toUpperCase()), "the default list shows real orders only");
    await go(`${SITE}/admin/orders?view=unpaid`, 1000);
    ok((await text("main")).includes(orderIds.pending.slice(-8).toUpperCase()), "the Unpaid view shows the unpaid order");
    await go(`${SITE}/admin/orders`, 1000);
    await fill("input[name=q]", orderIds.paid.slice(-8)); await js("document.querySelector('form[aria-label=\"Filter orders\"]').requestSubmit();1"); await sleep(1500);
    ok(/q=/.test(await js("location.search")) && (await text("main")).includes(orderIds.paid.slice(-8).toUpperCase()), "search by order number");
    ok(/^\/api\/admin\/orders\/export/.test(await js("new URL(document.querySelector('a[download]').href).pathname+new URL(document.querySelector('a[download]').href).search")) || (await js("document.querySelector('a[download]').getAttribute('href')")).startsWith("/api/admin/orders/export"), "Export CSV link");
  });
  await T("PB7", "Products: inline validation sends no request; a valid stock edit is saved; low stock is highlighted", async () => {
    await go(`${SITE}/admin/products`, 1500); await hook();
    ok(await exists("tr.low"), "a low-stock row should be highlighted");
    const row = `tr[data-product="${PBLOW}"]`;
    await fill(`${row} input[aria-label="Price of PB Low Treat"]`, "abc"); await clickSel(`${row} [data-save]`);
    ok(/price/i.test(await text(`${row} .adm-err`)), "a bad price should be refused inline");
    await fill(`${row} input[aria-label="Stock of PB Low Treat"]`, "-1"); await clickSel(`${row} [data-save]`);
    ok(await js(`[...document.querySelectorAll('${row} .adm-err')].some(e=>/whole number/i.test(e.innerText))`), "a negative stock should be refused inline");
    ok((await reqs("/PATCH/")) === 0, "no request may be sent while the numbers are invalid");
    await fill(`${row} input[aria-label="Price of PB Low Treat"]`, "950.00"); await fill(`${row} input[aria-label="Stock of PB Low Treat"]`, "7"); await clickSel(`${row} [data-save]`);
    await sleep(1500);
    ok(stockNow(PBLOW) === 7 && psql(`SELECT "priceMinor" FROM "Product" WHERE id='${PBLOW}'`) === "95000", "the new stock and price should be saved");
    await js("[...document.querySelectorAll('main .adm-actions button')].find(b=>/Add a product/.test(b.innerText)).click();1");
    await waitFor("!!document.querySelector('form[aria-label=\"Add a product\"]')"); await hook();
    await submit('form[aria-label="Add a product"]');
    ok(/3 characters/.test(await text("#perr-name")) && /price/i.test(await text("#perr-price")) && (await reqs("/POST/")) === 0, "an empty product form shows inline errors and sends nothing");
  });
  await T("PB8", "Messages (mark done) and Delivery (district off / on)", async () => {
    psql(`INSERT INTO "ContactMessage" (id, name, email, topic, message) VALUES ('qa-pb-msg-${RUN}','Pb Person','pb@example.test','Order','Where is my parcel ${RUN}, please?')`);
    await go(`${SITE}/admin/messages`, 1200); ok(new RegExp("Where is my parcel " + RUN).test(await text("main")), "the message should be listed");
    await clickSel(`[data-resolve="qa-pb-msg-${RUN}"]`); await waitFor(`!document.querySelector('main').innerText.includes('Where is my parcel ${RUN}')`, 8000, "message gone after Mark as done");
    ok(psql(`SELECT "resolvedAt" IS NOT NULL FROM "ContactMessage" WHERE id='qa-pb-msg-${RUN}'`) === "t", "resolvedAt should be set");
    await go(`${SITE}/admin/delivery`, 1200);
    ok(/Free/.test(await text("main")) && !/LKR/.test(await text("main")), "no fees on the delivery page");
    await clickSel('[data-district="Kandy"]'); await waitFor("document.querySelector('[data-district=Kandy]').innerText==='Not delivering'", 8000);
    ok(psql(`SELECT active FROM "DeliveryRate" WHERE district='Kandy'`) === "f", "Kandy should be switched off");
    await clickSel('[data-district="Kandy"]'); await waitFor("document.querySelector('[data-district=Kandy]').innerText==='We deliver here'", 8000);
  });
  await T("PB9", "No console errors, exceptions or broken images across the PB flows", async () => {
    await go(SITE, 1500); ok((await noBrokenImages()) === 0, "broken images on /");
    const bad = problems.filter((p) => p.step.startsWith("PB") && !(/40[134]/.test(p.text + p.kind) && /\/api\//.test(p.text)) && !/net-failed/.test(p.kind) && !/Bootstrap/.test(p.text));   // the PayHere page's own scripts (blocked in the test) complain about jQuery
    ok(bad.length === 0, `${bad.length} browser problems: ${bad.slice(0, 3).map((p) => `${p.step}: ${p.kind} ${p.text}`).join(" | ")}`);
  });
}

try {
  if (MODE === "sweep") await sweep(); else if (MODE === "pa") await petsAdoptionFlows(); else await flows();
} catch (e) { console.log("DRIVER ERROR:", e.message); }
finally {
  writeFileSync(`${OUT}/results-${MODE}.json`, JSON.stringify({ results, sweepRows, problems, navRequests: navRequests.slice(0, 20) }, null, 1));
  console.log(`\n${MODE}: ${results.filter((r) => r.status === "PASS").length}/${results.length} tests passed, ${sweepRows.length} controls swept, ${problems.length} browser problems`);
  chrome.kill(); await sleep(800); try { rmSync(`${OUT}/profile-${MODE}-${RUN}`, { recursive: true, force: true }); } catch { /* the folder is only test cache */ }
  process.exit(0);
}
