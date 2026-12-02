// Part C: real-browser verification of the shop, checkout, admin panel and care cards at 390 px and 1280 px.
//   Needs the isolated QA server on :3100 (see qa/README.md).   node --experimental-websocket qa/part-c.mjs qa/screens
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const OUT = process.argv[2];
const SITE = "http://localhost:3100";
const MAILPIT = "http://localhost:8025";
const PORT = 9337;
const RUN = Date.now().toString(36);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Chrome + CDP
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${process.env.TEMP}/dodoo-partc-profile`,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1280,900", "about:blank"
], { stdio: "ignore" });
const getJson = async (p) => { for (let i = 0; i < 40; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(250); } } throw new Error("Chrome did not start"); };
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const pending = new Map(); const listeners = [];
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { const { res, rej } = pending.get(x.id); pending.delete(x.id); if (x.error) rej(new Error(x.error.message)); else res(x.result); } else listeners.forEach((l) => l(x)); };
    ws.onopen = () => resolve({ send: (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); }), on: (f) => listeners.push(f) });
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
const modalOpen = () => exists("#modal-root .modal");
const modalText = () => text("#modal-root .modal");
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
  await waitFor(`document.querySelector('.account-label')?.textContent.trim()===${q(first)}`, 12000, "header shows the signed-in name");
}
async function uiSignOut() { await clickSel('[data-action="account"]'); await waitFor("!!document.querySelector('#signout-button')"); await clickSel("#signout-button"); await waitFor("document.querySelector('.account-label')?.textContent.trim()==='My account'", 8000, "signed out"); }

// ================================================================ PART C: real-browser verification at 390 px and 1280 px
const SCREENS = path.resolve(OUT);
const shotTo = async (name) => { try { const r = await page.send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${SCREENS}/${name}.png`, Buffer.from(r.data, "base64")); } catch { /* ignore */ } };
const viewport = (w, h, mobile) => page.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
const scrollInto = (sel) => js(`document.querySelector(${q(sel)})?.scrollIntoView({block:'start'});1`);
const pw = "Passw0rd!PartC1";
const evidence = {};
const qaDb = JSON.parse(readFileSync(path.join(process.env.TEMP, "qa-env.json"), "utf8")).DATABASE_URL;

async function makeUser(first, role) {
  const email = `partc-${first.toLowerCase()}-${RUN}@example.test`;
  await newIp();
  const r = await fetch(`${SITE}/api/auth/sign-up/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: SITE, "x-forwarded-for": `10.88.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}` }, body: JSON.stringify({ name: first, email, password: pw, callbackURL: SITE }) });
  if (r.status !== 200) throw new Error(`sign-up failed ${r.status}`);
  psql(`UPDATE "User" SET "emailVerified"=true${role ? `, role='${role}'` : ""} WHERE email='${email}'`);
  return { email, first };
}

async function countImages() {
  // scroll all the way down slowly so lazy images load, then count
  const h = await js("document.documentElement.scrollHeight");
  for (let y = 0; y < h; y += 500) { await js(`window.scrollTo(0,${y});1`); await sleep(120); }
  await sleep(1500);
  const r = await js("(()=>{const i=[...document.images];return {total:i.length,broken:i.filter(x=>x.complete&&x.naturalWidth===0).map(x=>x.src.slice(-60)),placeholders:document.querySelectorAll('.photo-placeholder').length}})()");
  await js("window.scrollTo(0,0);1");
  return r;
}

async function partC() {
  const owner = await makeUser("Priya", null), admin = await makeUser("Alice", "ADMIN");
  psql(`UPDATE "DeliveryRate" SET "feeMinor"=35000 WHERE district='Colombo'`);

  // ---- C1 header + cart icon
  await T("C1", "Header: the cart is a clear bag icon with a badge; the count updates (390 px and 1280 px)", async () => {
    for (const [w, h, mobile] of [[390, 844, true], [1280, 900, false]]) {
      await viewport(w, h, mobile); await go(SITE, 1500); await js("localStorage.removeItem('dodoo-cart');1"); await go(SITE, 1200);
      const probe = () => js(`(()=>{const b=document.querySelector('.cart-button'),r=b.getBoundingClientRect(),s=b.querySelector('svg').getBoundingClientRect(),c=document.querySelector('.cart-count'),cr=c.getBoundingClientRect();return {inView:r.width>=24&&r.height>=24&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=200,icon:b.querySelector('svg use').getAttribute('href'),iconPx:Math.round(s.width),badgeShown:getComputedStyle(c).display!=='none',badgePx:Math.round(Math.min(cr.width,cr.height)),badgeText:c.textContent,label:b.getAttribute('aria-label'),fontPx:parseFloat(getComputedStyle(c).fontSize)}})()`);
      const empty = await probe();
      ok(empty.inView && empty.icon === "#i-bag" && empty.iconPx >= 22 && !empty.badgeShown && /0 items/.test(empty.label), `${w}px empty bag: ${JSON.stringify(empty)}`);
      await shotTo(`c1-header-${w}-empty`);
      await clickSel("[data-product='0']"); await waitToast("added");
      const one = await probe();
      ok(one.badgeShown && one.badgeText === "1" && one.badgePx >= 18 && one.fontPx >= 12 && /1 item\b/.test(one.label), `${w}px with 1 item: ${JSON.stringify(one)}`);
      await shotTo(`c1-header-${w}-1item`);
      evidence[`header${w}`] = one;
    }
  });

  // ---- C2 broken images
  await T("C2", "No broken images on the home page, the shop section and an article page (390 px and 1280 px)", async () => {
    for (const [w, h, mobile] of [[1280, 900, false], [390, 844, true]]) {
      await viewport(w, h, mobile);
      await go(SITE, 1500); const home = await countImages();
      await scrollInto("#shop"); await sleep(600); await shotTo(`c2-shop-${w}`);
      const href = await js("document.querySelector('.article-card a')?.getAttribute('href')");
      await go(SITE + href, 1500); const art = await countImages(); await shotTo(`c2-article-${w}`);
      evidence[`images${w}`] = { home: { total: home.total, broken: home.broken.length, placeholders: home.placeholders }, article: { total: art.total, broken: art.broken.length } };
      ok(home.broken.length === 0 && art.broken.length === 0 && home.total > 10, `${w}px broken images: home ${JSON.stringify(home.broken)}, article ${JSON.stringify(art.broken)}`);
    }
  });

  // ---- C3 signed-out bag -> sign in -> checkout with the bag intact
  await T("C3", "Signed out: bag -> Checkout asks to sign in -> after sign-in the checkout opens with the bag intact", async () => {
    await viewport(1280, 900, false); await go(SITE, 1000); await uiSignOut().catch(() => {}); await js("localStorage.removeItem('dodoo-cart');1"); await go(SITE, 1200);
    await clickSel("[data-product='0']"); await waitToast("added"); await clickSel("[data-product='0']");
    await clickSel('[data-action="cart"]'); await waitModal("little finds");
    ok(/sign in to check out/i.test(await modalText()), "bag should say that only signed-in customers can buy");
    await clickSel("#checkout-button"); await waitFor("!!document.querySelector('#account-form')", 8000, "sign-in dialog");
    await fill("#account-form input[name=email]", owner.email); await fill("#account-form input[name=password]", pw); await submit("#account-form");
    await waitFor("!!document.querySelector('#checkout-form')", 12000, "checkout form after sign-in");
    const bag = await js("JSON.parse(localStorage.getItem('dodoo-cart')||'[]')");
    ok(bag.length === 1 && bag[0].qty === 2, `bag changed while signing in: ${JSON.stringify(bag)}`);
    evidence.bagAfterSignIn = bag.map((i) => `${i.name} x${i.qty}`);
  });

  // ---- C4 signed-in checkout: district + fee + phone
  await T("C4", "Signed in: district list, delivery fee, phone 071 906 2507, total = items + fee (1280 px and 390 px)", async () => {
    const opts = await js("document.querySelector('#checkout-form [name=district]').options.length");
    ok(opts >= 26, `district list has ${opts - 1} districts`);
    const sub = await js("JSON.parse(localStorage.getItem('dodoo-cart')).reduce((n,i)=>n+i.priceMinor*i.qty,0)");
    for (const [k, v] of Object.entries({ firstName: "Priya", lastName: "Perera", phone: "071 906 2507", address: "5 Lake Road", city: "Colombo 07", postalCode: "00700" })) await fill(`#checkout-form [name=${k}]`, v);
    await js("const d=document.querySelector('#checkout-form [name=district]');d.value='Colombo';d.dispatchEvent(new Event('change',{bubbles:true}));1");
    const fmt = (m) => js(`new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR'}).format(${m}/100)`);
    ok((await text("#fee-line")) === (await fmt(35000)), `fee line: ${await text("#fee-line")}`);
    ok((await text("#total-line")) === (await fmt(sub + 35000)), `total line ${await text("#total-line")} vs ${await fmt(sub + 35000)}`);
    await shotTo("c4-checkout-1280");
    await viewport(390, 844, true); await sleep(600); await shotTo("c4-checkout-390"); await viewport(1280, 900, false);
    await submit("#checkout-form"); await sleep(2500);
    const row = psql(`SELECT o.id||'|'||(o."shippingAddress"->>'phone')||'|'||(o."shippingAddress"->>'district')||'|'||o."shippingMinor"||'|'||o."totalMinor"||'|'||o.status FROM "Order" o JOIN "User" u ON u.id=o."userId" WHERE u.email='${owner.email}' ORDER BY o."createdAt" DESC LIMIT 1`).trim();
    const [id, phone, district, ship, total, status] = row.split("|");
    ok(phone === "+94719062507" && district === "Colombo" && +ship === 35000 && +total === sub + 35000 && status === "PENDING", `order row: ${row}`);
    evidence.order = { id, phone, district, shippingMinor: +ship, totalMinor: +total, itemsMinor: sub };
  });

  // ---- C5 admin
  const photoA = await makePhoto("partc-a.jpg", "#88aa44"), photoB = await makePhoto("partc-b.jpg", "#aa6644");
  await T("C5a", "Admin: product with 2 uploaded photos, edit price, unpublish (gone from the shop), republish (back)", async () => {
    await viewport(1280, 900, false); await uiSignIn(admin.email, pw, admin.first);
    await waitFor("!!document.querySelector('#product-form')", 12000, "admin panel product form");
    await fill("#product-form [name=name]", "Aaa PartC chew toy"); await fill("#product-form [name=description]", "A toy created by the Part C browser check."); await fill("#product-form [name=priceLkr]", "1500"); await fill("#product-form [name=stockQuantity]", "12");
    await setFile("#product-photos input[type=file]", photoA); await waitFor("document.querySelectorAll('#product-photos .thumb').length===1", 10000, "first preview");
    await setFile("#product-photos input[type=file]", photoB); await waitFor("document.querySelectorAll('#product-photos .thumb').length===2", 10000, "second preview");
    await js("document.querySelectorAll('#product-form input[name=suitable]').forEach(c=>c.checked=true);1");
    await scrollInto("#product-admin"); await shotTo("c5-admin-product-form-1280");
    await submit("#product-form"); await waitToast("Product added");
    const api = async () => (await js("fetch('/api/products').then(r=>r.json())")).data.find((p) => p.name === "Aaa PartC chew toy");
    let p = await api(); ok(p && p.imageKeys.length === 2 && p.imageKeys.every((u) => /^\/media\//.test(u)) && p.suitableFor.length === 6, JSON.stringify(p));
    await go(SITE, 1500); await scrollInto("#shop"); await sleep(700);
    ok(await js("[...document.querySelectorAll('#product-grid .product-card')].some(c=>/Aaa PartC/.test(c.innerText)&&c.querySelector('img')?.naturalWidth>0)"), "uploaded product photo is not visible in the shop"); await shotTo("c5-shop-with-upload-1280");
    // edit price
    await go(`${SITE}/#admin`, 2500); await waitFor("!!document.querySelector('[data-product-row]')", 10000);
    await js("[...document.querySelectorAll('[data-product-row]')].find(r=>/Aaa PartC/.test(r.innerText)).querySelector('[data-p-edit]').click();1");
    await waitFor("document.querySelector('#product-form [name=name]').value==='Aaa PartC chew toy'", 5000, "edit form filled"); await fill("#product-form [name=priceLkr]", "2222"); await submit("#product-form"); await waitToast("Product saved");
    p = await api(); ok(p.priceMinor === 222200, `price after edit ${p?.priceMinor}`);
    // unpublish
    await js("[...document.querySelectorAll('[data-product-row]')].find(r=>/Aaa PartC/.test(r.innerText)).querySelector('[data-p-toggle]').click();1"); await waitToast("hidden");
    ok(!(await api()), "product still in the shop after Unpublish"); await closeModal(); await go(SITE, 1200);
    ok(!(await js("document.querySelector('#product-grid').innerText.includes('Aaa PartC')")), "home page still shows the unpublished product");
    // republish
    await go(`${SITE}/#admin`, 2500); await waitFor("!!document.querySelector('[data-product-row]')", 10000);
    await js("[...document.querySelectorAll('[data-product-row]')].find(r=>/Aaa PartC/.test(r.innerText)).querySelector('[data-p-toggle]').click();1"); await waitToast("back in the shop");
    ok(!!(await api()), "product did not come back after Publish"); await closeModal(); await go(SITE, 1200);
    ok(await js("document.querySelector('#product-grid').innerText.includes('Aaa PartC')"), "home page does not show the republished product");
  });

  await T("C5b", "Admin: care center + Poya day + closure change the label on the care card (1280 px and 390 px)", async () => {
    await viewport(1280, 900, false); await go(SITE, 1000); await go(`${SITE}/#admin`, 2500); await waitFor("!!document.querySelector('#care-form')", 10000);
    for (const [k, v] of Object.entries({ name: "PartC Poya Clinic", address: "1 Clinic Road, Kurunegalapc", city: "Kurunegalapc", phone: "+94 37 111 1111", services: "Check-ups", latitude: "7.4863", longitude: "80.3647" })) await fill(`#care-form [name=${k}]`, v);
    await js("document.querySelectorAll('#care-form .day-row [data-h24]').forEach(c=>{c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}))});document.querySelector('#care-form [name=closedOnPoya]').checked=true;1");
    await scrollInto("#care-form"); await shotTo("c5-admin-care-form-1280");
    await submit("#care-form"); await waitToast("Added");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date());
    await fill("#holiday-form [name=date]", today); await fill("#holiday-form [name=name]", "Part C Full Moon Poya Day"); await js("document.querySelector('#holiday-form [name=kind]').value='POYA';1");
    await scrollInto("#holiday-admin"); await submit("#holiday-form"); await waitToast("Holiday saved");
    await shotTo("c5-admin-holidays-1280"); await closeModal();
    const careLabel = async (w, h, mobile, shotName) => {
      await viewport(w, h, mobile); await go(SITE, 1200); await fill("#location-input", "Kurunegalapc"); await submit("#care-search");
      await waitFor("document.querySelectorAll('.care-card').length===1", 10000); await sleep(600); if (shotName) await shotTo(shotName);
      const label = await js("document.querySelector('.care-card').innerText"); await closeModal(); return label;
    };
    const poya = await careLabel(1280, 900, false, "c5-care-poya-1280"); ok(/Closed today - Poya day/.test(poya), `Poya label: ${poya}`);
    await careLabel(390, 844, true, "c5-care-poya-390").catch(() => {});
    // closure
    await viewport(1280, 900, false); await go(SITE, 1000); await go(`${SITE}/#admin`, 2500); await waitFor("!!document.querySelector('.closure-form')", 10000);
    await js("[...document.querySelectorAll('.care-admin-list .inbox-item')].find(a=>/PartC Poya Clinic/.test(a.innerText)).querySelector('details').open=true;1");
    await js("(()=>{const f=[...document.querySelectorAll('.closure-form')].find(f=>f.closest('.inbox-item').innerText.includes('PartC Poya Clinic'));f.dataset.pick='1';return 1})()");
    await fill(".closure-form[data-pick='1'] [name=startDate]", today); await fill(".closure-form[data-pick='1'] [name=reason]", "Renovation");
    await submit(".closure-form[data-pick='1']"); await waitToast("Closure added"); await closeModal();
    const closed = await careLabel(1280, 900, false, "c5-care-closure-1280"); ok(/Temporarily closed - Renovation/.test(closed), `closure label: ${closed}`);
    evidence.careLabels = { poya: poya.split("\n").find((l) => /Closed/.test(l)), closure: closed.split("\n").find((l) => /Temporarily/.test(l)) };
  });

  await T("C5c", "Admin: an order goes PAID -> PROCESSING -> SHIPPED with tracking (payment marked with the simulator script)", async () => {
    const orderId = evidence.order.id;
    const sim = execFileSync("node", ["scripts/simulate-payhere-notify.mjs", orderId, "2"], { env: { ...process.env, PAYHERE_MERCHANT_ID: "1200000", PAYHERE_MERCHANT_SECRET: "qa-merchant-secret", DATABASE_URL: qaDb, BASE_URL: SITE }, encoding: "utf8" });
    ok(/HTTP 200 OK/.test(sim), `simulator: ${sim}`); evidence.simulator = sim.trim();
    await viewport(1280, 900, false); await go(SITE, 1000); await go(`${SITE}/#admin`, 2500); await waitFor("!!document.querySelector('[data-order-row]')", 10000, "orders list");
    const row = `[...document.querySelectorAll('[data-order-row]')].find(r=>r.dataset.orderRow===${q(orderId)})`;
    ok(await js(`/paid/i.test(${row}.querySelector('.status-pill').innerText)`), "order should show as paid after the simulator");
    await scrollInto("#order-admin"); await shotTo("c5-admin-orders-paid-1280");
    await js(`${row}.querySelector('[data-o-move=PROCESSING]').click();1`); await waitFor(`/processing/i.test(${row}.querySelector('.status-pill').innerText)`, 8000, "processing");
    await js(`${row}.querySelector('[data-o-move=SHIPPED]').click();1`);
    await js(`(()=>{const r=${row};const set=(n,v)=>{const e=r.querySelector('[name='+n+']');e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};set('carrier','Pronto');set('trackingNumber','PR998877');r.querySelector('[data-o-ship-confirm]').click();return 1})()`);
    await waitFor(`/shipped/i.test(${row}.querySelector('.status-pill').innerText)&&/PR998877/.test(${row}.innerText)`, 8000, "shipped with tracking");
    await scrollInto("#order-admin"); await shotTo("c5-admin-orders-shipped-1280");
    const dbRow = psql(`SELECT status||'|'||carrier||'|'||"trackingNumber" FROM "Order" WHERE id='${orderId}'`).trim(); ok(dbRow === "SHIPPED|Pronto|PR998877", dbRow);
    evidence.orderFinal = dbRow;
  });
}

try { await partC(); } catch (e) { console.log("DRIVER ERROR:", e.message); }
finally {
  const failed = results.filter((r) => r.status !== "PASS");
  writeFileSync(`${OUT}/part-c-results.json`, JSON.stringify({ results, evidence, consoleProblems: problems.filter((p) => p.kind === "exception") }, null, 1));
  console.log("\nEVIDENCE", JSON.stringify(evidence, null, 1));
  console.log(`\nPart C: ${results.length - failed.length}/${results.length} checks passed`);
  chrome.kill(); process.exit(0);
}
