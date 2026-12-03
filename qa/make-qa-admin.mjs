// Creates (or reuses) a verified ADMIN user in the throw-away QA database, for the accessibility audit of /admin.
//   BASE=http://localhost:3100 DATABASE_URL=…/dodoo_qa node qa/make-qa-admin.mjs  -> prints the e-mail address to use (password is the QA one)
import pg from "pg";
const BASE = process.env.BASE ?? "http://localhost:3100", MAILPIT = process.env.MAILPIT ?? "http://localhost:8025";
if (!process.env.DATABASE_URL || !/qa|test/i.test(process.env.DATABASE_URL)) { console.error("DATABASE_URL must be a QA/test database"); process.exit(2); }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const email = "qa-a11y-admin@example.test", password = "Passw0rd!QA";
const headers = { "Content-Type": "application/json", Origin: BASE, "x-forwarded-for": "10.44.0.7" };
if (!(await db.query(`SELECT 1 FROM "User" WHERE email=$1`, [email])).rowCount) {
  await fetch(`${BASE}/api/auth/sign-up/email`, { method: "POST", headers, body: JSON.stringify({ name: "A11y Admin", email, password, callbackURL: BASE }) });
  let link = null;
  for (let i = 0; i < 25 && !link; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()).messages ?? [];
    for (const m of list) { const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json(); link = [...(full.HTML || "").matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&")).find((l) => /verify-email/.test(l)) ?? null; }
    if (!link) await new Promise((r) => setTimeout(r, 300));
  }
  if (link) await fetch(link.replace(/^https?:\/\/[^/]+/, BASE), { redirect: "manual" });
}
await db.query(`UPDATE "User" SET role='ADMIN', "emailVerified"=true WHERE email=$1`, [email]);
await db.end();
console.log(email);
