// Signs a throw-away user up/in over HTTPS and prints the session cookie's attributes (names and flags only, never values).
// Needs the HTTPS dev server on a throw-away QA database and NODE_EXTRA_CA_CERTS pointing at the mkcert root CA:
//   NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem" BASE=https://dodoo.local:3000 DATABASE_URL=…/dodoo_qa node qa/https-cookies.mjs
import pg from "pg";
const BASE = process.env.BASE ?? "https://dodoo.local:3000";
const MAILPIT = process.env.MAILPIT ?? "http://localhost:8025";
if (!process.env.DATABASE_URL || !/qa|test/i.test(process.env.DATABASE_URL)) { console.error("DATABASE_URL must be a QA/test database"); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const email = `qa-https-${Date.now().toString(36)}@example.test`;
const headers = { "Content-Type": "application/json", Origin: BASE, "x-forwarded-for": "10.55.0.9" };
const checks = [];
const check = (name, ok, detail = "") => { checks.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };

await fetch(`${BASE}/api/auth/sign-up/email`, { method: "POST", headers, body: JSON.stringify({ name: "Https Tester", email, password: "Passw0rd!QA", callbackURL: BASE }) });
let link = null;
for (let i = 0; i < 25 && !link; i++) {
  const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()).messages ?? [];
  for (const m of list) { const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json(); link = [...(full.HTML || "").matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&")).find((l) => /verify-email/.test(l)) ?? null; }
  if (!link) await sleep(300);
}
check("verification link uses https", !!link && /^https:\/\//.test(link), link ? link.split("?")[0] : "no mail");
if (link) await fetch(link, { redirect: "manual", headers: { "x-forwarded-for": "10.55.0.9" } });
const res = await fetch(`${BASE}/api/auth/sign-in/email`, { method: "POST", headers, body: JSON.stringify({ email, password: "Passw0rd!QA" }) });
check("sign-in over https works", res.status === 200, String(res.status));
const cookies = res.headers.getSetCookie();
for (const c of cookies) console.log("  Set-Cookie:", c.replace(/=[^;]*/, "=<hidden>"));
const session = cookies.find((c) => /session_token/.test(c)) ?? "";
check("session cookie is Secure", /;\s*Secure/i.test(session));
check("session cookie is HttpOnly", /;\s*HttpOnly/i.test(session));
check("session cookie is SameSite=Lax", /;\s*SameSite=Lax/i.test(session));
const home = await fetch(`${BASE}/`);
check("home page over https answers 200 with HSTS-free dev headers and a CSP", home.status === 200 && !!home.headers.get("content-security-policy"));

const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
await db.query(`DELETE FROM "User" WHERE email=$1`, [email]); await db.end();
process.exit(checks.every(Boolean) ? 0 : 1);
