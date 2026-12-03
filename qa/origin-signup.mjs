// Browser check for the "Invalid origin" fix: on each address, open Create account, sign up, follow the verification link from Mailpit,
// sign in, and make sure the page logged no console errors. Needs the https dev server on a throw-away QA database.
//   node --experimental-websocket qa/origin-signup.mjs <absolute outDir> https://dodoo.local:3000 https://localhost:3000
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const OUT = path.resolve(process.argv[2] ?? "qa/screens/origin");
const BAD = process.argv.includes("--bad-origin");   // pretend the page was opened from an address Dodoo does not trust
const ADDRESSES = process.argv.slice(3).filter((a) => !a.startsWith("--")).length ? process.argv.slice(3).filter((a) => !a.startsWith("--")) : ["https://dodoo.local:3000", "https://localhost:3000"];
const MAILPIT = "http://localhost:8025";
const PORT = 9347, RUN = Date.now().toString(36);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = `${OUT}/profile-${RUN}`;
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--window-size=1280,900", "about:blank"], { stdio: "ignore" });
const getJson = async (p) => { for (let i = 0; i < 40; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(250); } } throw new Error("Chrome did not start"); };
const target = (await getJson("/json/list")).find((t) => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => {
  const x = JSON.parse(m.data);
  if (x.id && pending.has(x.id)) { pending.get(x.id)(x); pending.delete(x.id); return; }
  events.push(x);
  // --bad-origin: only the sign-up API call is sent with a foreign Origin header (the page itself loads normally)
  if (x.method === "Fetch.requestPaused") {
    const headers = Object.entries(x.params.request.headers).filter(([k]) => k.toLowerCase() !== "origin").map(([name, value]) => ({ name, value })); headers.push({ name: "Origin", value: "https://evil.example" });
    ws.send(JSON.stringify({ id: ++id, method: "Fetch.continueRequest", params: { requestId: x.params.requestId, headers } }));
  }
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
for (const d of ["Page", "Runtime", "Log", "Network"]) await send(`${d}.enable`);
const js = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "js error"); return r.result?.result?.value; };
const waitFor = async (cond, ms = 12000, label = cond) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await js(cond)) return true; } catch { /* navigating */ } await sleep(250); } throw new Error(`timeout waiting for: ${label}`); };
const q = JSON.stringify;
const fill = (sel, v) => js(`(()=>{const e=document.querySelector(${q(sel)});const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set;set.call(e,${q(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
const go = async (url) => { await send("Page.navigate", { url }); await sleep(500); await waitFor("document.readyState==='complete'", 20000).catch(() => {}); await sleep(1200); };
const mailLink = async (to) => { for (let i = 0; i < 40; i++) { const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()).messages ?? []; for (const m of list) { const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json(); const hit = [...(full.HTML || "").matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&")).find((l) => /verify-email/.test(l)); if (hit) return hit; } await sleep(400); } return null; };

let failed = 0, n = 0;
for (const address of ADDRESSES) {
  n++;
  const email = `qa-origin-${n}-${RUN}@example.test`, pw = "Passw0rd!QA", first = `Origin${n}`;
  const before = events.length;
  try {
    await send("Network.setExtraHTTPHeaders", { headers: { "x-forwarded-for": `10.77.${n}.${Math.floor(Math.random() * 200) + 1}` } });
    if (BAD) await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/auth/sign-up*" }] });
    await go(address);
    await js(`document.querySelector('[data-action="account"]').click()`); await waitFor("/welcome to dodoo/i.test(document.querySelector('#modal-root .modal')?.innerText||'')");
    await js(`[...document.querySelectorAll('#modal-root button')].find(b=>/create an account/i.test(b.innerText)).click()`); await waitFor("!!document.querySelector('#account-form[data-mode=signup]')");
    await fill("#account-form input[name=name]", `${first} Tester`); await fill("#account-form input[name=email]", email); await fill("#account-form input[name=password]", pw);
    await js(`document.querySelector('#account-form').requestSubmit()`);
    if (BAD) { await waitFor("/does not recognise/i.test(document.querySelector('#account-status')?.innerText||'')", 10000, "the friendly message"); const msg = await js("document.querySelector('#account-status').innerText"); console.log(`PASS  ${address} with a foreign Origin: shows \"${msg}\"`); continue; }
    await waitFor("/check your email/i.test(document.querySelector('#modal-root .modal')?.innerText||'')", 15000, "the 'Check your email' state");
    const link = await mailLink(email); if (!link) throw new Error("verification email never arrived");
    await go(link);                                              // activates the account (the link points at APP_URL)
    await go(address);                                           // back to this address, then sign in here
    await js(`document.querySelector('[data-action="account"]').click()`); await waitFor("!!document.querySelector('#account-form')");
    await fill("#account-form input[name=email]", email); await fill("#account-form input[name=password]", pw);
    await js(`document.querySelector('#account-form').requestSubmit()`);
    await waitFor(`document.querySelector('.account-label')?.textContent.trim()===${q(first)}`, 15000, "header shows the signed-in name");
    const errors = events.slice(before).filter((e) => (e.method === "Runtime.exceptionThrown") || (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") || (e.method === "Log.entryAdded" && e.params.entry.level === "error")).map((e) => e.params.entry?.text ?? e.params.args?.map((a) => a.value ?? a.description).join(" ") ?? "exception");
    const url = await js("location.origin");
    console.log(`PASS  ${address}: sign-up -> "check your email" -> verified -> signed in (page origin ${url}), console errors: ${errors.length}${errors.length ? " " + errors.join(" | ").slice(0, 200) : ""}`);
    if (errors.length) failed++;
    const shot = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${OUT}/signed-in-${n}.png`, Buffer.from(shot.result.data, "base64"));
  } catch (error) {
    failed++; console.log(`FAIL  ${address}: ${error.message}`);
    const text = await js("document.querySelector('#modal-root .modal')?.innerText||''").catch(() => ""); console.log("      dialog text:", String(text).replace(/\s+/g, " ").slice(0, 200));
  }
}
chrome.kill(); await sleep(800); try { rmSync(profile, { recursive: true, force: true }); } catch { /* cache only */ }
process.exit(failed ? 1 : 0);
