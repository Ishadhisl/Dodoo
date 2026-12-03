// Opens a URL in headless Chrome and reports what Chrome itself says about the connection (the same state that decides
// the padlock / "Not secure" label), plus mixed-content and console errors. Windows trust store is used, so the mkcert CA must be installed.
//   node --experimental-websocket qa/https-check.mjs https://dodoo.local:3000 qa/screens/https
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const URL_TO_OPEN = process.argv[2] ?? "https://dodoo.local:3000";
const OUT = process.argv[3] ?? "qa/screens/https";
const WIDTH = Number(process.argv[4] ?? 1280);
const PORT = 9341;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.resolve(OUT)}/profile`, "--no-first-run", "--hide-scrollbars", `--window-size=${WIDTH},900`, "about:blank"], { stdio: "ignore" });
const getJson = async (p) => { for (let i = 0; i < 40; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(250); } } throw new Error("Chrome did not start"); };
const target = (await getJson("/json/list")).find((t) => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x); pending.delete(x.id); } else events.push(x); };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
for (const d of ["Page", "Runtime", "Security", "Log", "Network"]) await send(`${d}.enable`);
await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: WIDTH < 500 });
await send("Page.navigate", { url: URL_TO_OPEN });
await sleep(5000);
const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const sec = events.filter((e) => e.method === "Security.securityStateChanged").map((e) => e.params).at(-1);
const consoleErrors = events.filter((e) => (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") || (e.method === "Log.entryAdded" && e.params.entry.level === "error")).map((e) => (e.params.entry?.text ?? e.params.args?.map((a) => a.value ?? a.description).join(" ")).slice(0, 160));
const info = await ev(`({ url: location.href, protocol: location.protocol, isSecureContext, title: document.title, images: document.images.length, broken: [...document.images].filter(i => i.complete && i.naturalWidth === 0).length, scrollW: document.documentElement.scrollWidth, innerW: innerWidth })`);
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(`${OUT}/https-${WIDTH}.png`, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify({ chromeSecurityState: sec?.securityState, explanations: (sec?.explanations ?? []).map((e) => `${e.securityState}: ${e.summary}`), page: info, consoleErrors }, null, 2));
chrome.kill();
process.exit(sec?.securityState === "secure" ? 0 : 1);
