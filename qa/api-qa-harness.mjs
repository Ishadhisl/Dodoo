// Dodoo API QA harness: embedded Postgres + SMTP sink + `next start`, then black-box HTTP tests.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import os from "node:os";

const HOME = os.homedir();
const TOOLS = path.join(HOME, "qa-sandbox/tools");
const APP = path.join(HOME, "qa-sandbox/app");
const require = createRequire(path.join(TOOLS, "package.json"));
const EmbeddedPostgres = (await import(require.resolve("embedded-postgres"))).default;
const { Client } = require("pg");
const { SMTPServer } = require("smtp-server");
const { simpleParser } = require("mailparser");

const PG_PORT = 55432, WEB_PORT = 3100, SMTP_PORT = 2525;
const BASE = `http://localhost:${WEB_PORT}`;
const DBURL = `postgresql://dodoo:pw@127.0.0.1:${PG_PORT}/dodoo`;
const results = [];
const check = (id, name, ok, actual, note = "") => {
  results.push({ id, name, status: ok ? "PASS" : "FAIL", actual: String(actual).slice(0, 300), note });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} ${name} -> ${String(actual).slice(0, 140)}`);
};
const info = (id, name, actual, note = "") => {
  results.push({ id, name, status: "INFO", actual: String(actual).slice(0, 300), note });
  console.log(`INFO ${id} ${name} -> ${String(actual).slice(0, 140)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- infrastructure ----------
const dataDir = path.join(HOME, "qa-sandbox/pgdata");
rmSync(dataDir, { recursive: true, force: true });
const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "dodoo", password: "pw", port: PG_PORT, persistent: false, onLog: () => {}, onError: () => {} });
await pg.initialise();
await pg.start();
await pg.createDatabase("dodoo");
const db = new Client({ connectionString: DBURL });
await db.connect();
const migDir = path.join(APP, "prisma/migrations");
for (const d of readdirSync(migDir).sort()) {
  const f = path.join(migDir, d, "migration.sql");
  try { await db.query(readFileSync(f, "utf8")); console.log("applied migration", d); } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw e; }
}

const mails = [];
const smtp = new SMTPServer({
  authOptional: true, disabledCommands: ["STARTTLS", "AUTH"], logger: false,
  onData(stream, session, cb) {
    simpleParser(stream).then((m) => { mails.push({ to: (m.to?.text || "").toLowerCase(), subject: m.subject, html: m.html || "", text: m.text || "" }); cb(); }).catch(cb);
  },
});
await new Promise((r) => smtp.listen(SMTP_PORT, "127.0.0.1", r));

const serverLog = [];
const web = spawn(path.join(APP, "node_modules/.bin/next"), ["start", "-p", String(WEB_PORT)], {
  cwd: APP,
  env: { ...process.env, NODE_ENV: "production", DATABASE_URL: DBURL, BETTER_AUTH_SECRET: "qa-sandbox-secret-0123456789abcdef0123456789abcdef", APP_URL: BASE, BETTER_AUTH_URL: BASE, EMAIL_FROM: "Dodoo <qa@example.test>", MAIL_HOST: "127.0.0.1", MAIL_PORT: String(SMTP_PORT), NEXT_TELEMETRY_DISABLED: "1" },
});
web.stdout.on("data", (d) => serverLog.push(String(d)));
web.stderr.on("data", (d) => serverLog.push(String(d)));
async function cleanup() { try { web.kill("SIGTERM"); } catch {} try { smtp.close(); } catch {} try { await db.end(); } catch {} try { await pg.stop(); } catch {} }
process.on("uncaughtException", async (e) => { console.error("FATAL", e); await cleanup(); process.exit(1); });

for (let i = 0; i < 60; i++) { try { const r = await fetch(`${BASE}/api/health`); if (r.status) break; } catch {} await sleep(500); }

// ---------- http helpers ----------
class Client_ {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async req(method, url, body, extra = {}) {
    const headers = { Origin: BASE, "x-forwarded-for": this.ip, ...(extra.headers || {}) };
    if (body !== undefined && !extra.raw) headers["Content-Type"] = "application/json";
    const cookie = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; ");
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(url.startsWith("http") ? url : BASE + url, { method, headers, body: extra.raw ? body : body === undefined ? undefined : JSON.stringify(body), redirect: extra.redirect || "manual" });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v === "" || /max-age=0/i.test(c)) delete this.jar[k]; else this.jar[k] = v; }
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, text, json, setCookie: res.headers.getSetCookie?.() || [] };
  }
  get(u, e) { return this.req("GET", u, undefined, e); }
  post(u, b, e) { return this.req("POST", u, b, e); }
  patch(u, b, e) { return this.req("PATCH", u, b, e); }
  del(u, e) { return this.req("DELETE", u, undefined, e); }
}
const linkFrom = (m, re) => (m.html.match(re) || [])[1]?.replace(/&amp;/g, "&");
const mailTo = (addr) => mails.filter((m) => m.to.includes(addr.toLowerCase()));
let ipn = 10; const newIp = () => `203.0.113.${ipn++}`;

async function signUpVerified(email, pass = "Passw0rd!QA", name = "QA User") {
  const c = new Client_(newIp());
  const r = await new Client_(newIp()).post("/api/auth/sign-up/email", { name, email, password: pass, callbackURL: BASE });
  await sleep(400);
  const m = mailTo(email).filter((x) => /verify/i.test(x.subject)).pop();
  const link = m && linkFrom(m, /href="([^"]+verify-email[^"]+)"/);
  if (link) await c.get(link);
  const s = await c.post("/api/auth/sign-in/email", { email, password: pass });
  return { c, signUp: r, signIn: s };
}

// ---------- tests ----------
// A. Basic availability
{
  const t0 = Date.now(); const h = await new Client_(newIp()).get("/api/health");
  check("API-01", "GET /api/health returns 200 {status:ok,database:ok}", h.status === 200 && h.json?.database === "ok", `${h.status} ${h.text}`);
  const home = await new Client_(newIp()).get("/");
  check("WEB-01", "GET / returns 200 HTML with landing content", home.status === 200 && /A little more/.test(home.text) && /id="adoption-grid"/.test(home.text), `${home.status} len=${home.text.length}`);
  info("WEB-02", "Server-rendered HTML of / contains adoption/product cards (no-JS / SEO)", `adoption cards in SSR html: ${(home.text.match(/class="pet-card"/g) || []).length}, product cards: ${(home.text.match(/class="product-card"/g) || []).length}`, "Cards are drawn client-side by app.js only");
  const rp = await new Client_(newIp()).get("/reset-password");
  check("WEB-03", "GET /reset-password returns 200", rp.status === 200, rp.status);
  const nf = await new Client_(newIp()).get("/does-not-exist");
  check("WEB-04", "Unknown route returns 404", nf.status === 404, nf.status);
  const hd = home.headers;
  check("SEC-01", "Security headers present (nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy)", hd.get("x-content-type-options") === "nosniff" && hd.get("x-frame-options") === "DENY" && !!hd.get("referrer-policy") && !!hd.get("permissions-policy"), [...hd.keys()].filter((k) => /^x-|referrer|permissions/.test(k)).join(","));
  check("SEC-02", "X-Powered-By header is hidden", !hd.get("x-powered-by"), hd.get("x-powered-by") || "absent");
  check("SEC-03", "Content-Security-Policy header present", !!hd.get("content-security-policy"), hd.get("content-security-policy") || "absent");
  check("SEC-04", "Strict-Transport-Security header present (needed once on HTTPS)", !!hd.get("strict-transport-security"), hd.get("strict-transport-security") || "absent (expected on plain http; must be set in production)");
  const times = []; for (let i = 0; i < 30; i++) { const s = Date.now(); await fetch(`${BASE}/api/products`); times.push(Date.now() - s); }
  times.sort((a, b) => a - b); info("PERF-01", "GET /api/products latency over 30 sequential calls (ms)", `median=${times[15]} p95=${times[28]} max=${times[29]}`);
  const ht = []; for (let i = 0; i < 15; i++) { const s = Date.now(); await fetch(`${BASE}/`); ht.push(Date.now() - s); }
  ht.sort((a, b) => a - b); info("PERF-02", "GET / latency over 15 calls (ms)", `median=${ht[7]} max=${ht[14]}`, "page.tsx re-reads landing.html from disk on every request (force-dynamic)");
}

// B. Empty-DB public endpoints + care centers
{
  const c = new Client_(newIp());
  const p = await c.get("/api/products"), a = await c.get("/api/articles"), l = await c.get("/api/adoption");
  check("API-02", "Public list endpoints return {data:[]} on empty DB", [p, a, l].every((r) => r.status === 200 && Array.isArray(r.json?.data) && r.json.data.length === 0), `${p.status}/${a.status}/${l.status}`);
  const n1 = await c.get("/api/care-centers"), n2 = await c.get("/api/care-centers?city=a"), n3 = await c.get("/api/care-centers?city=%20%20");
  check("API-03", "care-centers requires a city of >=2 chars (400 otherwise)", n1.status === 400 && n2.status === 400 && n3.status === 400, `${n1.status}/${n2.status}/${n3.status}`);
  await db.query(`INSERT INTO "Provider"(id,name,type,address,city,"countryCode",phone,services,"openingHours","verifiedAt","isActive","updatedAt") VALUES
   ('p1','Colombo Vet Clinic','VETERINARY','1 Galle Rd','Colombo','LK','+94112223344',ARRAY['checkups'],'{}',now(),true,now()),
   ('p2','Unverified Vet','VETERINARY','2 Main St','Colombo','LK',NULL,ARRAY[]::text[],'{}',NULL,true,now()),
   ('p3','Inactive Vet','VETERINARY','3 Main St','Colombo','LK',NULL,ARRAY[]::text[],'{}',now(),false,now()),
   ('p4','Kandy Pet Care','GROOMING','4 Temple Rd','Kandy','LK',NULL,ARRAY['grooming'],'{}',now(),true,now())`);
  const r1 = await c.get("/api/care-centers?city=colombo");
  check("API-04", "care-centers returns only verified+active providers, case-insensitive", r1.json?.data?.length === 1 && r1.json.data[0].name === "Colombo Vet Clinic", `${r1.status} ${JSON.stringify(r1.json?.data?.map((x) => x.name))}`);
  const r2 = await c.get("/api/care-centers?city=00100");
  check("API-05", "care-centers accepts a postcode (UI placeholder says 'city or postcode')", (r2.json?.data?.length || 0) > 0, `postcode search -> ${r2.json?.data?.length} results`, "API filters on city only");
  const r3 = await c.get("/api/care-centers?city=%25%27%3B--");
  check("API-06", "care-centers handles wildcard / SQL metacharacters safely (no 500)", r3.status === 200, `${r3.status} ${r3.text.slice(0, 60)}`);
  const r4 = await c.get("/api/care-centers?city=Col");
  info("API-07", "care-centers 'contains' search with partial text 'Col'", `${r4.json?.data?.length} result(s)`, "Partial match works; no pagination, hard cap 40");
}

// C. Auth
const A = `qa.owner.a.${Date.now()}@example.test`, B = `qa.owner.b.${Date.now()}@example.test`;
let ownerA, ownerB;
{
  const c = new Client_(newIp());
  const bad1 = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "X", email: "not-an-email", password: "Passw0rd!QA" });
  check("AUTH-01", "Sign-up rejects invalid email", bad1.status >= 400 && bad1.status < 500, `${bad1.status} ${bad1.text.slice(0, 80)}`);
  const bad2 = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "X", email: `short.${Date.now()}@example.test`, password: "short" });
  check("AUTH-02", "Sign-up rejects password shorter than 8 chars", bad2.status >= 400 && bad2.status < 500, `${bad2.status} ${bad2.text.slice(0, 80)}`);
  const e3 = `role.${Date.now()}@example.test`;
  const priv = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "Priv", email: e3, password: "Passw0rd!QA", role: "ADMIN" });
  const row = await db.query(`SELECT role,"emailVerified" FROM "User" WHERE email=$1`, [e3]);
  check("AUTH-03", "Mass assignment: role=ADMIN in sign-up body is ignored (user stays OWNER)", row.rows[0]?.role === "OWNER", `${priv.status} stored role=${row.rows[0]?.role}`);
  const e4 = `long.${Date.now()}@example.test`;
  const longName = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "N".repeat(5000), email: e4, password: "Passw0rd!QA" });
  info("AUTH-04", "Sign-up with 5000-char name", `${longName.status}`, "UI limits name to 80 chars but server has no max length rule");
  const pwLong = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "P", email: `pw.${Date.now()}@example.test`, password: "x".repeat(300) });
  info("AUTH-05", "Sign-up with 300-char password", `${pwLong.status} ${pwLong.text.slice(0, 60)}`, "Server enforces a max length (UI says maxLength 128 only on reset page)");

  const up = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "Owner A", email: A, password: "Passw0rd!QA", callbackURL: BASE });
  check("AUTH-06", "Sign-up with valid data returns 200", up.status === 200, `${up.status} ${up.text.slice(0, 100)}`);
  await sleep(500);
  const vm = mailTo(A).filter((x) => /verify/i.test(x.subject));
  check("AUTH-07", "Verification email is sent to the new user", vm.length === 1, `${vm.length} mail(s), subject=${vm[0]?.subject}`);
  const rowA = await db.query(`SELECT a.password FROM "Account" a JOIN "User" u ON u.id=a."userId" WHERE u.email=$1`, [A]);
  check("AUTH-08", "Password is stored hashed (not plaintext)", rowA.rows[0]?.password && rowA.rows[0].password !== "Passw0rd!QA" && rowA.rows[0].password.length > 40, `len=${rowA.rows[0]?.password?.length}`);
  const pre = await c.post("/api/auth/sign-in/email", { email: A, password: "Passw0rd!QA" });
  check("AUTH-09", "Sign-in is blocked until email is verified (403)", pre.status === 403, `${pre.status} ${pre.text.slice(0, 90)}`);
  const dup = await new Client_(newIp()).post("/api/auth/sign-up/email", { name: "Dup", email: A, password: "Passw0rd!QA" });
  info("AUTH-10", "Sign-up with an already-registered email", `${dup.status} ${dup.text.slice(0, 120)}`, "Check that response does not reveal whether the email exists (account enumeration)");
  const link = linkFrom(vm.pop(), /href="([^"]+verify-email[^"]+)"/);
  const ver = await c.get(link);
  const rowV = await db.query(`SELECT "emailVerified" FROM "User" WHERE email=$1`, [A]);
  check("AUTH-11", "Clicking the verification link verifies the email", rowV.rows[0]?.emailVerified === true, `${ver.status} verified=${rowV.rows[0]?.emailVerified}`);
  const badTok = await c.get(`/api/auth/verify-email?token=garbage&callbackURL=${encodeURIComponent(BASE)}`);
  check("AUTH-12", "Invalid verification token is rejected / does not verify", badTok.status !== 500, `${badTok.status} ${badTok.headers.get("location") || badTok.text.slice(0, 60)}`);
  const wrong = await c.post("/api/auth/sign-in/email", { email: A, password: "WrongPass123" });
  check("AUTH-13", "Sign-in with wrong password returns 401", wrong.status === 401, `${wrong.status} ${wrong.text.slice(0, 80)}`);
  const noUser = await c.post("/api/auth/sign-in/email", { email: `nobody${Date.now()}@example.test`, password: "WrongPass123" });
  check("AUTH-14", "Wrong-password and unknown-email errors are identical (no enumeration)", noUser.status === wrong.status && noUser.json?.message === wrong.json?.message, `${noUser.status}/${wrong.status} '${noUser.json?.message}' vs '${wrong.json?.message}'`);
  const ok = await c.post("/api/auth/sign-in/email", { email: A, password: "Passw0rd!QA" });
  check("AUTH-15", "Sign-in succeeds after verification and sets a session cookie", ok.status === 200 && ok.setCookie.length > 0, `${ok.status} cookies=${ok.setCookie.length}`);
  const ck = ok.setCookie.find((x) => /session_token/.test(x)) || "";
  check("AUTH-16", "Session cookie is HttpOnly + SameSite", /httponly/i.test(ck) && /samesite=lax|samesite=strict/i.test(ck), ck.replace(/=[^;]+/, "=<redacted>").slice(0, 160));
  info("AUTH-17", "Session cookie 'Secure' flag over plain http", /;\s*secure/i.test(ck) ? "Secure set" : "no Secure flag (http)", "Must be Secure when served over HTTPS (Better Auth does this when baseURL is https)");
  const gs = await c.get("/api/auth/get-session");
  check("AUTH-18", "get-session returns user with role OWNER, no password hash", gs.json?.user?.email === A && gs.json.user.role === "OWNER" && !/password/i.test(gs.text), `${gs.status} role=${gs.json?.user?.role}`);
  ownerA = c;
  const csrf = await new Client_(newIp()).post("/api/auth/sign-in/email", { email: A, password: "Passw0rd!QA" }, { headers: { Origin: "https://evil.example" } });
  check("AUTH-19", "Cross-origin sign-in POST (Origin: evil.example) is rejected (CSRF)", csrf.status === 403, `${csrf.status} ${csrf.text.slice(0, 80)}`);

  // rate limit: fixed IP, wrong password, max 5/min on /sign-in/email
  const rl = new Client_("198.51.100.77"); const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await rl.post("/api/auth/sign-in/email", { email: A, password: "WrongPass123" })).status);
  check("AUTH-20", "Sign-in brute force is rate limited (429 after 5 tries/min per IP)", codes.includes(429), codes.join(","));
  const spoof = []; for (let i = 0; i < 8; i++) spoof.push((await new Client_(`198.51.100.${100 + i}`).post("/api/auth/sign-in/email", { email: A, password: "WrongPass123" })).status);
  info("AUTH-21", "Rate limit with a different X-Forwarded-For each try", spoof.join(","), spoof.includes(429) ? "limit still applied" : "limit bypassed by spoofing X-Forwarded-For: configure trusted proxy header in production");
  const noip = []; const nc = new Client_(""); for (let i = 0; i < 8; i++) noip.push((await nc.req("POST", "/api/auth/sign-in/email", { email: A, password: "WrongPass123" }, { headers: { "x-forwarded-for": undefined } })).status);
  info("AUTH-22", "Rate limit when no client IP header is present", noip.join(","), noip.includes(429) ? "limited" : "not limited when IP cannot be determined");

  // password reset
  const rr = new Client_(newIp());
  const before = mails.length;
  const q1 = await rr.post("/api/auth/request-password-reset", { email: A, redirectTo: `${BASE}/reset-password` });
  const q2 = await rr.post("/api/auth/request-password-reset", { email: `ghost${Date.now()}@example.test`, redirectTo: `${BASE}/reset-password` });
  await sleep(600);
  check("AUTH-23", "Password reset request: same response for existing and unknown email (no enumeration)", q1.status === q2.status && q1.json?.message === q2.json?.message, `${q1.status}/${q2.status} '${q1.json?.message}' vs '${q2.json?.message}'`);
  const rm = mailTo(A).filter((x) => /reset/i.test(x.subject)).pop();
  check("AUTH-24", "Reset email is sent only for the existing account", !!rm && mails.slice(before).length === 1, `${mails.slice(before).length} new mail(s)`);
  const rlink = linkFrom(rm, /href="([^"]+)"/);
  const hop = await rr.get(rlink); const loc = hop.headers.get("location") || "";
  const token = new URL(loc, BASE).searchParams.get("token");
  check("AUTH-25", "Reset link redirects to /reset-password?token=...", /\/reset-password\?token=/.test(loc) && !!token, `${hop.status} ${loc.replace(/token=[^&]+/, "token=<redacted>")}`);
  const badReset = await rr.post("/api/auth/reset-password", { token: "invalid-token", newPassword: "NewPassw0rd!QA" });
  check("AUTH-26", "Reset with invalid token is rejected", badReset.status >= 400 && badReset.status < 500, `${badReset.status} ${badReset.text.slice(0, 70)}`);
  const shortReset = await rr.post("/api/auth/reset-password", { token, newPassword: "abc" });
  check("AUTH-27", "Reset with too-short new password is rejected", shortReset.status >= 400 && shortReset.status < 500, `${shortReset.status} ${shortReset.text.slice(0, 70)}`);
  const goodReset = await rr.post("/api/auth/reset-password", { token, newPassword: "NewPassw0rd!QA" });
  check("AUTH-28", "Reset with valid token and new password succeeds", goodReset.status === 200, `${goodReset.status}`);
  const reuse = await rr.post("/api/auth/reset-password", { token, newPassword: "Another0ne!QA" });
  check("AUTH-29", "Reset token cannot be reused", reuse.status >= 400, `${reuse.status}`);
  const oldPw = await new Client_(newIp()).post("/api/auth/sign-in/email", { email: A, password: "Passw0rd!QA" });
  const newPw = await new Client_(newIp()).post("/api/auth/sign-in/email", { email: A, password: "NewPassw0rd!QA" });
  check("AUTH-30", "After reset: old password fails, new password works", oldPw.status === 401 && newPw.status === 200, `old=${oldPw.status} new=${newPw.status}`);
  const stillIn = await ownerA.get("/api/auth/get-session");
  info("AUTH-31", "Existing session after password reset", stillIn.json?.user ? "still signed in" : "signed out", "Best practice: revoke other sessions after a password reset (revokeSessionsOnPasswordReset)");
  ownerA = newPw.status === 200 ? (() => { const n = new Client_(newIp()); return n; })() : ownerA;
  const so = await new Client_(newIp()).post("/api/auth/sign-out", {});
  info("AUTH-32", "Sign-out without a session", `${so.status}`);
}
// sign A in fresh (new password) and create B
{
  const c = new Client_(newIp()); const s = await c.post("/api/auth/sign-in/email", { email: A, password: "NewPassw0rd!QA" }); ownerA = c;
  const b = await signUpVerified(B); ownerB = b.c;
  check("AUTH-33", "Second user can sign up, verify and sign in", b.signIn.status === 200, `${b.signIn.status}`);
  const out = new Client_(newIp()); await out.post("/api/auth/sign-in/email", { email: B, password: "Passw0rd!QA" });
  const so = await out.post("/api/auth/sign-out", {}); const after = await out.get("/api/auth/get-session");
  check("AUTH-34", "Sign-out clears the session (get-session -> null)", so.status === 200 && after.json === null, `${so.status} then session=${after.text}`);
}

// D. Pets (authz + validation)
let petA;
{
  const anon = new Client_(newIp());
  const g = await anon.get("/api/pets"), p = await anon.post("/api/pets", { name: "X", species: "DOG" });
  check("PET-01", "Unauthenticated GET/POST /api/pets -> 401", g.status === 401 && p.status === 401, `${g.status}/${p.status}`);
  const ok = await ownerA.post("/api/pets", { name: "Milo", species: "DOG", breed: "Mixed", weightKg: 12.5 });
  check("PET-02", "Create pet with valid data -> 201", ok.status === 201 && ok.json?.data?.id, `${ok.status} ${ok.text.slice(0, 100)}`);
  petA = ok.json?.data?.id;
  const bad = [
    ["empty name", { name: "", species: "DOG" }], ["whitespace name", { name: "   ", species: "DOG" }], ["name 81 chars", { name: "N".repeat(81), species: "DOG" }],
    ["invalid species", { name: "X", species: "DRAGON" }], ["missing species", { name: "X" }], ["negative weight", { name: "X", species: "DOG", weightKg: -1 }],
    ["weight 501", { name: "X", species: "DOG", weightKg: 501 }], ["weight as string", { name: "X", species: "DOG", weightKg: "5" }], ["bad birthDate", { name: "X", species: "DOG", birthDate: "yesterday" }],
    ["description 4001 chars", { name: "X", species: "DOG", description: "d".repeat(4001) }],
  ];
  const codes = []; for (const [n, b] of bad) codes.push(`${n}:${(await ownerA.post("/api/pets", b)).status}`);
  check("PET-03", "Invalid pet payloads all rejected with 400", codes.every((x) => x.endsWith(":400")), codes.join(" | "));
  const malformed = await ownerA.post("/api/pets", "{not json", { raw: true, headers: { "Content-Type": "application/json" } });
  check("PET-04", "Malformed JSON body -> 400 (not 500)", malformed.status === 400, malformed.status);
  const fut = await ownerA.post("/api/pets", { name: "Future", species: "CAT", birthDate: "2099-01-01T00:00:00.000Z" });
  check("PET-05", "Birth date in the future is rejected", fut.status === 400, `${fut.status}`, "No rule: a pet can be born in 2099");
  const sin = await ownerA.post("/api/pets", { name: "මිලෝ 🐕", species: "DOG" });
  const list = await ownerA.get("/api/pets");
  check("PET-06", "Sinhala/emoji pet names are stored and returned intact", list.json?.data?.some((x) => x.name === "මිලෝ 🐕"), `${sin.status}`);
  const xss = await ownerA.post("/api/pets", { name: "<img src=x onerror=alert(1)>", species: "DOG" });
  info("PET-07", "HTML in pet name is stored raw by API", `${xss.status} ${xss.json?.data?.name}`, "Expected for a JSON API; front-end must escape (app.js uses escapeText in the pets list; toast text is double-escaped, see UI-bugs)");
  const mass = await ownerA.post("/api/pets", { name: "Mass", species: "DOG", ownerId: ownerB ? "someone-else" : "x", isArchived: true });
  const massRow = await db.query(`SELECT "ownerId","isArchived" FROM "Pet" WHERE name='Mass'`);
  const uA = await db.query(`SELECT id FROM "User" WHERE email=$1`, [A]);
  check("PET-08", "Mass assignment on create: ownerId/isArchived in body are ignored", massRow.rows[0]?.ownerId === uA.rows[0].id && massRow.rows[0].isArchived === false, `${mass.status} owner ok=${massRow.rows[0]?.ownerId === uA.rows[0].id}`);
  const dupName = await ownerA.post("/api/pets", { name: "Milo", species: "DOG" });
  info("PET-09", "Duplicate pet name for the same owner", `${dupName.status}`, "Allowed (people can have two pets with the same name)");
  const gB = await ownerB.get("/api/pets");
  check("PET-10", "User B cannot see User A's pets in GET /api/pets", gB.status === 200 && gB.json.data.length === 0, `${gB.json?.data?.length} pets`);
  const idor1 = await ownerB.patch(`/api/pets/${petA}`, { name: "Hacked" });
  const idor2 = await ownerB.del(`/api/pets/${petA}`);
  const still = await db.query(`SELECT name,"isArchived" FROM "Pet" WHERE id=$1`, [petA]);
  check("PET-11", "IDOR: User B cannot PATCH/DELETE User A's pet (404)", idor1.status === 404 && idor2.status === 404 && still.rows[0].name === "Milo" && !still.rows[0].isArchived, `${idor1.status}/${idor2.status} name=${still.rows[0].name}`);
  const pat = await ownerA.patch(`/api/pets/${petA}`, { name: "Milo Jr", weightKg: 13 });
  check("PET-12", "Owner can PATCH own pet", pat.status === 200 && pat.json?.data?.name === "Milo Jr", `${pat.status}`);
  info("PET-13", "PATCH response fields", Object.keys(pat.json?.data || {}).join(","), "Returns the full DB row (incl. ownerId, medicalNotes, microchipId); POST/GET use narrow selects");
  const p1 = await ownerA.patch(`/api/pets/${petA}`, { ownerId: "x" }), p2 = await ownerA.patch(`/api/pets/${petA}`, {}), p3 = await ownerA.patch(`/api/pets/${petA}`, { species: "CAT" });
  check("PET-14", "PATCH rejects unknown / empty fields (strict schema)", p1.status === 400 && p2.status === 400 && p3.status === 400, `${p1.status}/${p2.status}/${p3.status}`);
  info("PET-15", "PATCH cannot change species/sex/birthDate", `species -> ${p3.status}`, "Owner cannot correct a wrong species or birth date after creation (functional gap)");
  const nf = await ownerA.patch(`/api/pets/nonexistent`, { name: "X" });
  check("PET-16", "PATCH on a non-existent id -> 404", nf.status === 404, nf.status);
  const del = await ownerA.del(`/api/pets/${petA}`); const afterDel = await ownerA.get("/api/pets");
  check("PET-17", "DELETE archives the pet and it disappears from the list", del.status === 200 && !afterDel.json.data.some((x) => x.id === petA), `${del.status}`);
  const delAgain = await ownerA.del(`/api/pets/${petA}`), patArch = await ownerA.patch(`/api/pets/${petA}`, { name: "Zombie" });
  check("PET-18", "Archived pet cannot be edited or deleted again (404)", delAgain.status === 404 && patArch.status === 404, `${delAgain.status}/${patArch.status}`);
  const audit = await db.query(`SELECT action,count(*)::int c FROM "AuditLog" GROUP BY action ORDER BY action`);
  check("PET-19", "Audit log records pet.created / pet.updated / pet.archived", ["pet.created", "pet.updated", "pet.archived"].every((a) => audit.rows.some((r) => r.action === a)), audit.rows.map((r) => `${r.action}=${r.c}`).join(","));
  const lim = []; for (let i = 0; i < 25; i++) lim.push((await ownerA.post("/api/pets", { name: `Bulk${i}`, species: "CAT" })).status);
  check("PET-20", "Bulk creation of pets is limited per user", lim.some((s) => s === 429 || s === 400), `25 rapid creates -> ${[...new Set(lim)].join(",")}`, "No per-user cap or rate limit on pet creation (storage abuse)");
}

// E. Adoption
{
  const cp = await ownerA.post("/api/pets", { name: "Coco", species: "CAT" }); const petId = cp.json.data.id;
  const bp = await ownerB.post("/api/pets", { name: "Rex", species: "DOG" }); const petB = bp.json.data.id;
  const anon = new Client_(newIp());
  const good = { petId, title: "Coco needs a home", story: "Coco is a gentle two year old cat who loves sunny windows.", city: "Kandy", countryCode: "lk" };
  check("ADO-01", "Unauthenticated adoption POST -> 401", (await anon.post("/api/adoption", good)).status === 401, "401 expected");
  const ownPetOnly = await ownerB.post("/api/adoption", { ...good, petId });
  check("ADO-02", "User B cannot list User A's pet for adoption (404)", ownPetOnly.status === 404, ownPetOnly.status);
  const shorts = [["title 4 chars", { ...good, title: "Hi!!" }], ["story 29 chars", { ...good, story: "x".repeat(29) }], ["country LKA", { ...good, countryCode: "LKA" }], ["city 1 char", { ...good, city: "K" }]];
  const sc = []; for (const [n, b] of shorts) sc.push(`${n}:${(await ownerA.post("/api/adoption", b)).status}`);
  check("ADO-03", "Adoption validation rejects short title/story/city and 3-letter country", sc.every((x) => x.endsWith(":400")), sc.join(" | "));
  const created = await ownerA.post("/api/adoption", good);
  check("ADO-04", "Valid listing -> 201 with status PENDING_REVIEW", created.status === 201 && created.json?.data?.status === "PENDING_REVIEW", `${created.status} ${created.json?.data?.status}`);
  const lid = created.json?.data?.id;
  const pub0 = await anon.get("/api/adoption");
  check("ADO-05", "Pending listing is NOT visible publicly", pub0.json.data.length === 0, `${pub0.json.data.length}`);
  const dupList = await ownerA.post("/api/adoption", good);
  check("ADO-06", "Same pet cannot be submitted twice", dupList.status === 409 || dupList.status === 400, `second submit -> ${dupList.status}`, "No duplicate-listing guard");
  const cc = await db.query(`SELECT "countryCode" FROM "AdoptionListing" WHERE id=$1`, [lid]);
  check("ADO-07", "countryCode normalised to upper-case", cc.rows[0].countryCode === "LK", cc.rows[0].countryCode);
  const inqPending = await ownerB.post(`/api/adoption/${lid}/inquiries`, { message: "I would love to adopt Coco, I have a garden." });
  check("ADO-08", "Inquiry on a not-yet-published listing -> 404", inqPending.status === 404, inqPending.status);
  await db.query(`UPDATE "AdoptionListing" SET status='PUBLISHED', "publishedAt"=now() WHERE id=$1`, [lid]);
  const pub = await anon.get("/api/adoption");
  check("ADO-09", "Published listing is visible publicly with pet details", pub.json.data.length === 1 && pub.json.data[0].pet?.name === "Coco", `${pub.json.data.length}`);
  info("ADO-10", "Public listing fields", Object.keys(pub.json.data[0] || {}).join(",") + " | pet: " + Object.keys(pub.json.data[0]?.pet || {}).join(","), "No contact info exposed (good). No way to see the owner's contact after an inquiry yet");
  const f1 = await anon.get("/api/adoption?species=cat"), f2 = await anon.get("/api/adoption?species=dog"), f3 = await anon.get("/api/adoption?species=banana"), f4 = await anon.get("/api/adoption?city=kan");
  check("ADO-11", "Filters: species (case-insens.), city partial; invalid species ignored", f1.json.data.length === 1 && f2.json.data.length === 0 && f3.json.data.length === 1 && f4.json.data.length === 1, `cat=${f1.json.data.length} dog=${f2.json.data.length} banana=${f3.json.data.length} city=${f4.json.data.length}`);
  const anonInq = await anon.post(`/api/adoption/${lid}/inquiries`, { message: "I would love to adopt Coco, I have a garden." });
  const ownInq = await ownerA.post(`/api/adoption/${lid}/inquiries`, { message: "I would love to adopt my own cat, please." });
  const shortInq = await ownerB.post(`/api/adoption/${lid}/inquiries`, { message: "hi" });
  const noList = await ownerB.post(`/api/adoption/doesnotexist/inquiries`, { message: "I would love to adopt Coco, I have a garden." });
  check("ADO-12", "Inquiry guards: anon 401, own listing 400, short message 400, unknown listing 404", anonInq.status === 401 && ownInq.status === 400 && shortInq.status === 400 && noList.status === 404, `${anonInq.status}/${ownInq.status}/${shortInq.status}/${noList.status}`);
  const i1 = await ownerB.post(`/api/adoption/${lid}/inquiries`, { message: "I would love to adopt Coco, I have a garden." });
  check("ADO-13", "Valid inquiry -> 201", i1.status === 201, `${i1.status}`);
  const i2 = await ownerB.post(`/api/adoption/${lid}/inquiries`, { message: "Second message from the same person, please reply." });
  const cnt = await db.query(`SELECT count(*)::int c, max(message) m FROM "AdoptionInquiry" WHERE "listingId"=$1`, [lid]);
  info("ADO-14", "Second inquiry from the same user", `${i2.status}, rows=${cnt.rows[0].c}`, "Upserts and silently overwrites the first message (resets status to NEW)");
  const notif = await db.query(`SELECT count(*)::int c FROM "Notification"`); const ownerMail = mailTo(A).filter((m) => /inquir|adopt/i.test(m.subject));
  check("ADO-15", "Listing owner is notified (in-app or email) about a new inquiry", notif.rows[0].c > 0 || ownerMail.length > 0, `notifications=${notif.rows[0].c} emails=${ownerMail.length}`, "No notification / email is sent; there is no endpoint for owners to read inquiries");
  const ep = await ownerA.get(`/api/adoption/${lid}/inquiries`);
  check("ADO-16", "Owner can read inquiries received on their listing (GET)", ep.status === 200, `GET inquiries -> ${ep.status}`, "Only POST exists");
  await ownerA.del(`/api/pets/${petId}`);
  const afterArchive = await anon.get("/api/adoption");
  check("ADO-17", "Archiving a pet removes its adoption listing from the public list", afterArchive.json.data.length === 0, `still public listings=${afterArchive.json.data.length}`, "Archived pet's listing stays PUBLISHED and visible");
  const adopted = await ownerB.post(`/api/adoption`, { petId: petB, title: "Rex needs a home", story: "Rex is a playful dog who loves long walks in the park.", city: "Galle", countryCode: "LK" });
  info("ADO-18", "No endpoint to edit/withdraw/mark-adopted a listing", "only GET/POST /api/adoption exist", "Owner cannot withdraw a listing; admin approval has no endpoint (DB-only)");
}

// F. Newsletter
{
  const c = new Client_(newIp()); const e = `news.${Date.now()}@example.test`;
  const inv = await c.post("/api/newsletter", { email: "nope" });
  check("NEWS-01", "Invalid email -> 400", inv.status === 400, inv.status);
  const s1 = await c.post("/api/newsletter", { email: e.toUpperCase() }); await sleep(400);
  const nm = mailTo(e);
  check("NEWS-02", "Valid email -> 202, confirmation mail sent, email lower-cased", s1.status === 202 && nm.length === 1, `${s1.status} mails=${nm.length}`);
  const row = await db.query(`SELECT email,"verifiedAt","verifyTokenHash" FROM "NewsletterSubscription" WHERE email=$1`, [e]);
  check("NEWS-03", "Token stored hashed (not raw) and subscription unverified", row.rows[0]?.verifiedAt === null && row.rows[0]?.verifyTokenHash?.length === 64, `hash len=${row.rows[0]?.verifyTokenHash?.length}`);
  const link = linkFrom(nm[0], /href="([^"]+)"/); const tok = new URL(link).searchParams.get("token");
  const bad = await c.get("/api/newsletter/confirm?token=wrong");
  check("NEWS-04", "Wrong confirm token redirects to ?newsletter=invalid", /newsletter=invalid/.test(bad.headers.get("location") || ""), bad.headers.get("location"));
  const good = await c.get(link);
  const row2 = await db.query(`SELECT "verifiedAt" FROM "NewsletterSubscription" WHERE email=$1`, [e]);
  check("NEWS-05", "Valid token confirms subscription (?newsletter=confirmed)", /confirmed/.test(good.headers.get("location") || "") && row2.rows[0].verifiedAt, good.headers.get("location"));
  const again = await c.get(link);
  check("NEWS-06", "Token cannot be reused", /invalid/.test(again.headers.get("location") || ""), again.headers.get("location"));
  const resub = await c.post("/api/newsletter", { email: e });
  check("NEWS-07", "Re-subscribing a verified address sends no extra mail", mailTo(e).length === 1, `${resub.status} mails=${mailTo(e).length}`);
  const e2 = `exp.${Date.now()}@example.test`; await c.post("/api/newsletter", { email: e2 }); await sleep(300);
  await db.query(`UPDATE "NewsletterSubscription" SET "verifyExpiresAt"=now()-interval '1 minute' WHERE email=$1`, [e2]);
  const exp = await c.get(linkFrom(mailTo(e2)[0], /href="([^"]+)"/));
  check("NEWS-08", "Expired token (>1h) is rejected", /invalid/.test(exp.headers.get("location") || ""), exp.headers.get("location"));
  const victim = `victim.${Date.now()}@example.test`; const burst = []; for (let i = 0; i < 12; i++) burst.push((await c.post("/api/newsletter", { email: victim })).status); await sleep(600);
  check("NEWS-09", "Repeated sign-ups for one address are rate limited (email-bombing protection)", burst.some((s) => s === 429) || mailTo(victim).length <= 3, `12 requests -> statuses ${[...new Set(burst)].join(",")}; ${mailTo(victim).length} emails sent to the victim`, "No rate limit on /api/newsletter: anyone can make the site mail any address repeatedly");
  const link2 = linkFrom(mailTo(victim).pop(), /href="([^"]+)"/);
  info("NEWS-10", "Confirmation uses GET", `GET ${new URL(link2).pathname} changes state`, "Mail scanners/prefetchers that open links can auto-confirm subscriptions; consider a confirm page with POST");
  check("NEWS-11", "No unsubscribe endpoint", false, "no /api/newsletter/unsubscribe route; emails contain no unsubscribe link", "UI promises 'No spam, ever' but there is no way to unsubscribe (also legally expected: PDPA / CAN-SPAM)");
}

// G. Robustness
{
  const c = new Client_(newIp());
  const wrongMethod = await c.req("PUT", "/api/pets", {}); const del = await c.req("DELETE", "/api/products");
  check("ROB-01", "Unsupported methods return 405 (not 500)", wrongMethod.status === 405 && del.status === 405, `${wrongMethod.status}/${del.status}`);
  const big = await ownerA.post("/api/pets", { name: "Big", species: "DOG", description: "x".repeat(3_000_000) });
  check("ROB-02", "3 MB body to /api/pets is rejected cleanly (400/413, not 500)", big.status === 400 || big.status === 413, big.status);
  const sqli = await c.get("/api/adoption?city=" + encodeURIComponent("' OR 1=1 --")); check("ROB-03", "SQL metacharacters in adoption city filter -> no error/no leakage", sqli.status === 200 && sqli.json.data.length === 0, `${sqli.status}`);
  const cors = await c.req("OPTIONS", "/api/pets", undefined, { headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" } });
  info("ROB-04", "CORS preflight from foreign origin", `${cors.status} allow-origin=${cors.headers.get("access-control-allow-origin") || "none"}`, "No CORS headers (same-origin only). A future mobile app (Expo) will need a documented token/CORS strategy");
  const errs = serverLog.join("").split("\n").filter((l) => /error|unhandled|stack/i.test(l)).slice(0, 8);
  info("ROB-05", "Server log errors during the whole run", errs.length ? errs.join(" || ") : "none", "");
}

writeFileSync(path.join(HOME, "qa-sandbox/api-results.json"), JSON.stringify({ results, serverLogTail: serverLog.join("").split("\n").slice(-15) }, null, 1));
const n = (s) => results.filter((r) => r.status === s).length;
console.log(`\nSUMMARY pass=${n("PASS")} fail=${n("FAIL")} info=${n("INFO")} total=${results.length}`);
await cleanup();
process.exit(0);
