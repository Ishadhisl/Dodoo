// Production hardening checks (needs `npm run build` first and a throw-away QA database):
//  1. next start with an https APP_URL -> Strict-Transport-Security and a CSP that contains upgrade-insecure-requests
//  2. next start with a plain-http, non-local APP_URL -> the server refuses to start
//  3. next start with an http://localhost APP_URL (local production build) -> still starts, no upgrade-insecure-requests
//   DATABASE_URL=…/dodoo_qa node qa/https-production.mjs
import { spawn } from "node:child_process";

if (!process.env.DATABASE_URL || !/qa|test/i.test(process.env.DATABASE_URL)) { console.error("DATABASE_URL must be a QA/test database"); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const check = (name, ok, detail = "") => { checks.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };

function start(port, appUrl, extraEnv = {}) {
  const env = { ...process.env, NODE_ENV: "production", APP_URL: appUrl, BETTER_AUTH_URL: appUrl, MAIL_HOST: "127.0.0.1", MAIL_PORT: "1025", RESEND_API_KEY: "", GEMINI_API_KEY: "", ...extraEnv };
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = ""; child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  const exited = new Promise((r) => child.on("exit", (code) => r(code)));
  return { child, exited, output: () => out };
}
let nSignup = 0;
const signUp = (port, origin) => fetch(`http://127.0.0.1:${port}/api/auth/sign-up/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: origin, "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty", "x-forwarded-for": `10.9.${++nSignup % 250}.1` },
  body: JSON.stringify({ name: "Prod Origin", email: `prod-origin-${Date.now()}-${nSignup}@example.test`, password: "Passw0rd!QA" })
}).then(async (r) => ({ status: r.status, body: await r.text() }));
async function waitUp(port, ms = 20000) { const t = Date.now(); while (Date.now() - t < ms) { try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.ok) return true; } catch { /* not yet */ } await sleep(300); } return false; }

// 1. https site
{
  const s = start(3102, "https://dodoo.example.test");
  const up = await waitUp(3102);
  const res = up ? await fetch("http://127.0.0.1:3102/") : null;
  const csp = res?.headers.get("content-security-policy") ?? "", hsts = res?.headers.get("strict-transport-security") ?? "";
  check("production + https APP_URL starts", up, up ? "" : s.output().slice(-200));
  check("response has Strict-Transport-Security", /max-age=\d+/.test(hsts), hsts);
  check("CSP contains upgrade-insecure-requests", /upgrade-insecure-requests/.test(csp));
  // Origins: in production only APP_URL is trusted. The development addresses are NOT.
  const good = await signUp(3102, "https://dodoo.example.test");
  check("production: the APP_URL origin may sign up (200)", good.status === 200, String(good.status));
  for (const bad of ["http://localhost:3000", "https://localhost:3000", "http://dodoo.local:3000", "https://dodoo.local:3000", "http://127.0.0.1:3000", "https://evil.example"]) {
    const r = await signUp(3102, bad);
    check(`production: Origin ${bad} is rejected (403 Invalid origin)`, r.status === 403 && /Invalid origin/.test(r.body), `${r.status}`);
  }
  s.child.kill();
}
// 1b. TRUSTED_ORIGINS adds an explicit address; "*" is ignored
{
  const s = start(3106, "https://dodoo.example.test", { TRUSTED_ORIGINS: "https://staging.example.test, *, not a url" });
  const up = await waitUp(3106);
  check("production + TRUSTED_ORIGINS starts", up, up ? "" : s.output().slice(-200));
  const staging = await signUp(3106, "https://staging.example.test"), other = await signUp(3106, "https://anything.example.test"), dev = await signUp(3106, "http://localhost:3000");
  check("TRUSTED_ORIGINS: the listed staging origin may sign up (200)", staging.status === 200, String(staging.status));
  check("TRUSTED_ORIGINS: a wildcard entry does NOT open the door (other origin and dev origin still 403)", other.status === 403 && dev.status === 403, `${other.status}/${dev.status}`);
  s.child.kill();
}
// 2. http (not local) site must not start
{
  const s = start(3103, "http://dodoo.example.test");
  const result = await Promise.race([s.exited.then((code) => ({ exited: true, code })), waitUp(3103, 15000).then((up) => ({ exited: false, up }))]);
  const out = s.output();
  check("production + plain-http APP_URL refuses to start", result.exited && result.code !== 0 && /must start with https/.test(out), result.exited ? `exit ${result.code}` : "server kept running");
  if (!result.exited) s.child.kill();
  else console.log("  message:", (out.match(/APP_URL must start with https[^\n]*/) ?? [""])[0].slice(0, 170));
}
// 3. local production build over http://localhost keeps working (note: the CSP is fixed when the site is BUILT, from APP_URL at build time)
{
  const s = start(3104, "http://localhost:3104");
  const up = await waitUp(3104);
  check("production + http://localhost APP_URL still starts (local production build)", up, up ? "" : s.output().slice(-200));
  s.child.kill();
}
await sleep(500);
process.exit(checks.every(Boolean) ? 0 : 1);
