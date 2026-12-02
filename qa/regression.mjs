// Regression checks for the QA-report fixes (D-02 … D-21).
// Needs: a running Dodoo server (BASE), Mailpit (MAILPIT) and a THROW-AWAY database (DATABASE_URL)
// that the server uses. It creates test users and publishes a listing directly in that database.
//
//   BASE=http://localhost:3100 DATABASE_URL=postgresql://…/dodoo_qa node qa/regression.mjs
import pg from "pg";

const BASE = process.env.BASE ?? "http://localhost:3100";
const MAILPIT = process.env.MAILPIT ?? "http://localhost:8025";
if (!process.env.DATABASE_URL || !/qa|test/i.test(process.env.DATABASE_URL)) {
  console.error("Set DATABASE_URL to a throw-away QA/test database (its name must contain 'qa' or 'test').");
  process.exit(2);
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

const run = Date.now().toString(36);
const results = [];
const check = (id, name, ok, detail = "") => { results.push({ id, name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? `  (${detail})` : ""}`); };
let ipCounter = 1;
const newIp = () => `10.77.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(ip = newIp()) { this.ip = ip; this.cookies = new Map(); }
  async req(method, path, body, headers = {}) {
    const res = await fetch(BASE + path, {
      method, redirect: "manual",
      headers: { Origin: BASE, "x-forwarded-for": this.ip, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) this.cookies.set(k, v); else this.cookies.delete(k); }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, json, text, headers: res.headers };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b, h) { return this.req("POST", p, b ?? {}, h); }
  patch(p, b) { return this.req("PATCH", p, b); }
  del(p) { return this.req("DELETE", p); }
}

async function mails(to) {
  const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  return (await r.json()).messages ?? [];
}
async function latestLink(to, pattern) {
  for (let i = 0; i < 20; i++) {
    const list = await mails(to);
    for (const m of list) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      const links = [...(full.HTML || "").matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&"));
      const hit = links.find((l) => pattern.test(l));
      if (hit) return hit;
    }
    await sleep(300);
  }
  return null;
}
async function verifiedUser(name) {
  const email = `qa-${name.toLowerCase()}-${run}@example.test`;
  const c = new Client();
  await c.post("/api/auth/sign-up/email", { name, email, password: "Passw0rd!QA", callbackURL: BASE });
  const link = await latestLink(email, /verify-email/);
  if (link) await fetch(link.replace(/^https?:\/\/[^/]+/, BASE), { redirect: "manual", headers: { "x-forwarded-for": c.ip } });
  const s = await c.post("/api/auth/sign-in/email", { email, password: "Passw0rd!QA" });
  if (s.status !== 200) throw new Error(`Could not sign in ${email}: ${s.status} ${s.text}`);
  return { c, email };
}

// ---------- D-03 health assistant ----------
for (const [msg, want] of [["My dog can’t stand up", "urgent"], ["my dog ate chocolate", "urgent"], ["මගේ බල්ලාට හුස්ම ගන්න අමාරුයි", "urgent"], ["seizure", "urgent"], ["What is the best food for a puppy?", "general"]]) {
  const r = await new Client().post("/api/assistant", { message: msg });
  check("D-03", `assistant "${msg}" → ${want}`, r.json?.data?.level === want, r.json?.data?.level);
}

// ---------- D-15 sign-up name limit ----------
{
  const r = await new Client().post("/api/auth/sign-up/email", { name: "x".repeat(5000), email: `qa-long-${run}@example.test`, password: "Passw0rd!QA", callbackURL: BASE });
  check("D-15", "sign-up rejects a 5000-character name", r.status >= 400 && r.status < 500, String(r.status));
}

const A = await verifiedUser("OwnerA");
const B = await verifiedUser("AdopterB");

// ---------- D-15 / D-21 pets ----------
{
  const future = await A.c.post("/api/pets", { name: "Future", species: "DOG", birthDate: "2099-01-01T00:00:00.000Z" });
  check("D-15", "future birth date rejected", future.status === 400, String(future.status));
}
const pet = (await A.c.post("/api/pets", { name: "Tom & Jerry", species: "DOG", medicalNotes: "secret" })).json.data;
{
  const r = await A.c.patch(`/api/pets/${pet.id}`, { species: "CAT", birthDate: "2020-05-01T00:00:00.000Z" });
  check("D-15", "species and birth date can be edited", r.status === 200 && r.json.data.species === "CAT", String(r.status));
  check("D-21", "PATCH response has no ownerId/microchipId/medicalNotes", r.status === 200 && !("ownerId" in r.json.data) && !("medicalNotes" in r.json.data) && !("microchipId" in r.json.data));
}

// ---------- D-05 duplicate listing ----------
const listing = (await A.c.post("/api/adoption", { petId: pet.id, title: "Tom needs a home", story: "A very good and gentle companion looking for a loving family.", city: "Colombo", countryCode: "LK" })).json.data;
{
  const again = await A.c.post("/api/adoption", { petId: pet.id, title: "Tom needs a home 2", story: "A very good and gentle companion looking for a loving family.", city: "Colombo", countryCode: "LK" });
  check("D-05", "second active listing for the same pet is blocked", again.status === 409, String(again.status));
}
// No admin approval screen yet: publish directly in the QA database.
await db.query(`UPDATE "AdoptionListing" SET status='PUBLISHED', "publishedAt"=now() WHERE id=$1`, [listing.id]);

// ---------- D-02 inquiry reaches the owner ----------
{
  const r = await B.c.post(`/api/adoption/${listing.id}/inquiries`, { message: "Hello! We have a big garden and lots of love to give." });
  check("D-02", "adopter can send an inquiry", r.status === 201, String(r.status));
  const own = await A.c.get(`/api/adoption/${listing.id}/inquiries`);
  check("D-02", "owner can read the inquiry with adopter contact", own.status === 200 && own.json.data[0]?.adopter?.email === B.email, String(own.status));
  const other = await B.c.get(`/api/adoption/${listing.id}/inquiries`);
  check("D-02", "non-owner cannot read inquiries", other.status === 404, String(other.status));
  const mine = await A.c.get("/api/adoption/mine");
  check("D-02", "owner's listing overview includes the inquiry", mine.json?.data?.[0]?.inquiries?.length === 1);
  const notes = await A.c.get("/api/notifications");
  check("D-02", "owner gets an in-app notification", notes.json?.unread >= 1, String(notes.json?.unread));
  await sleep(500);
  const mail = (await mails(A.email)).some((m) => /would like to adopt/i.test(m.Subject));
  check("D-02", "owner gets an email", mail);
}

// ---------- D-05 archive removes listing ----------
{
  await A.c.del(`/api/pets/${pet.id}`);
  const list = await new Client().get("/api/adoption");
  check("D-05", "archived pet disappears from public adoption list", !list.json.data.some((l) => l.id === listing.id));
}

// ---------- D-04 newsletter ----------
{
  const email = `qa-news-${run}@example.test`;
  let statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await new Client().post("/api/newsletter", { email })).status);
  await sleep(800);
  const sent = (await mails(email)).length;
  check("D-04", "12 sign-ups for one address send at most 2 emails", sent <= 2, `${sent} sent`);
  const one = new Client();
  for (let i = 0; i < 6; i++) statuses = [(await one.post("/api/newsletter", { email: `qa-news-ip${i}-${run}@example.test` })).status];
  check("D-04", "6th sign-up from one IP within an hour gets 429", statuses[0] === 429, String(statuses[0]));
}

// ---------- D-09 unsubscribe ----------
{
  const email = `qa-news-${run}@example.test`;
  const link = await latestLink(email, /unsubscribe/);
  check("D-09", "confirmation email contains an unsubscribe link", !!link);
  if (link) {
    const r = await fetch(link.replace(/^https?:\/\/[^/]+/, BASE), { redirect: "manual" });
    check("D-09", "unsubscribe link works", /unsubscribed$/.test(r.headers.get("location") || ""), r.headers.get("location"));
    const bad = await fetch(`${BASE}/api/newsletter/unsubscribe?email=${encodeURIComponent(email)}&sig=forged`, { redirect: "manual" });
    check("D-09", "forged unsubscribe link rejected", /unsubscribe-invalid/.test(bad.headers.get("location") || ""));
    const row = await db.query(`SELECT "unsubscribedAt" FROM "NewsletterSubscription" WHERE email=$1`, [email]);
    check("D-09", "unsubscribedAt is set", !!row.rows[0]?.unsubscribedAt);
  }
}

// ---------- D-16 password reset ends other sessions ----------
{
  const before = await A.c.get("/api/auth/get-session");
  const helper = new Client();
  await helper.post("/api/auth/request-password-reset", { email: A.email, redirectTo: `${BASE}/reset-password` });
  const link = await latestLink(A.email, /reset-password/);
  const token = link && (new URL(link).pathname.split("/").pop() || new URL(link).searchParams.get("token"));
  const r = await helper.post("/api/auth/reset-password", { newPassword: "N3wPassw0rd!QA", token });
  const after = await A.c.get("/api/auth/get-session");
  check("D-16", "old session is signed out after a password reset", !!before.json?.user && r.status === 200 && !after.json?.user, `reset ${r.status}`);
}

// ---------- D-07 care centers ----------
{
  const pc = await new Client().get("/api/care-centers?q=00700");
  check("D-07", "postcode search finds a provider", pc.json?.data?.length >= 1, String(pc.json?.data?.length));
  const near = await new Client().get("/api/care-centers?lat=6.9271&lng=79.8612");
  const d = near.json?.data?.map((p) => p.distanceKm) ?? [];
  check("D-07", "location search is sorted by distance", d.length > 1 && d.every((v, i) => i === 0 || v >= d[i - 1]));
  check("D-07", "results include opening hours", !!near.json?.data?.[0]?.openingHours?.mon);
}

// ---------- D-14 / D-19 headers & metadata ----------
{
  const home = await fetch(BASE + "/");
  check("D-14", "Content-Security-Policy header present", !!home.headers.get("content-security-policy"));
  const html = await home.text();
  check("D-19", "footer shows the current year", html.includes(`© ${new Date().getFullYear()} Dodoo`));
  check("D-20", "server HTML contains pet and product cards", (html.match(/class="pet-card"/g) || []).length > 0 && (html.match(/class="product-card"/g) || []).length > 0);
  check("D-19", "robots.txt and sitemap.xml exist", (await fetch(BASE + "/robots.txt")).status === 200 && (await fetch(BASE + "/sitemap.xml")).status === 200);
  const fav = await fetch(BASE + "/favicon.ico", { redirect: "manual" });
  check("D-19", "/favicon.ico no longer 404", fav.status !== 404, String(fav.status));
  check("D-19", "PNG app icon", (await fetch(BASE + "/pwa-icon/192")).headers.get("content-type") === "image/png");
}

// =================== Requirements 2–10 ===================
const C = await verifiedUser("OwnerC");
const D = await verifiedUser("AdopterD");
const E = await verifiedUser("AdminE");
await db.query(`UPDATE "User" SET role='ADMIN' WHERE email=$1`, [E.email]);

// ---------- Req 3: admin review ----------
const petC = (await C.c.post("/api/pets", { name: "Rex", species: "DOG" })).json.data;
const listC = (await C.c.post("/api/adoption", { petId: petC.id, title: "Rex needs a home", story: "Rex is a calm and friendly dog who loves walks and naps.", city: "Kandy", countryCode: "LK" })).json.data;
{
  check("REQ-3", "non-staff cannot open the review queue", (await C.c.get("/api/admin/listings")).status === 403);
  const queue = await E.c.get("/api/admin/listings");
  check("REQ-3", "admin sees the pending listing", queue.status === 200 && queue.json.data.some((l) => l.id === listC.id));
  const ok = await E.c.post(`/api/admin/listings/${listC.id}`, { decision: "approve" });
  check("REQ-3", "admin approves → listing is public", ok.status === 200 && (await new Client().get("/api/adoption")).json.data.some((l) => l.id === listC.id));
}

// ---------- Req 4: health records & reminders ----------
{
  const next = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const r = await C.c.patch(`/api/pets/${petC.id}`, { vaccinations: [{ name: "Rabies", date: "2026-01-10", nextDue: next }], allergies: ["chicken"], medications: [] });
  check("REQ-4", "vaccinations and allergies can be saved", r.status === 200 && r.json.data.allergies[0] === "chicken", String(r.status));
  const rem = await C.c.get(`/api/pets/${petC.id}/reminders`);
  check("REQ-4", "vaccine 'next due' creates a reminder automatically", rem.json?.data?.some((x) => /Rabies/.test(x.title)));
  const soon = await C.c.post(`/api/pets/${petC.id}/reminders`, { title: "Checkup", dueAt: new Date(Date.now() + 3600000).toISOString() });
  check("REQ-4", "owner can add a checkup reminder", soon.status === 201);
  check("REQ-4", "another user cannot add reminders to this pet", (await D.c.post(`/api/pets/${petC.id}/reminders`, { title: "x x", dueAt: new Date().toISOString() })).status === 404);
  check("REQ-4", "cron endpoint requires the secret", (await fetch(`${BASE}/api/cron/reminders`)).status === 401);
  const cron = await fetch(`${BASE}/api/cron/reminders`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((x) => x.json());
  await sleep(500);
  check("REQ-4", "due reminder is emailed once", cron.data?.emailed >= 1 && (await mails(C.email)).some((m) => /Reminder for Rex/.test(m.Subject)), JSON.stringify(cron.data));
  const again = await fetch(`${BASE}/api/cron/reminders`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((x) => x.json());
  check("REQ-4", "second cron run does not resend", again.data?.emailed === 0);
  const done = await C.c.patch(`/api/reminders/${soon.json.data.id}`, { completed: true });
  check("REQ-4", "reminder can be marked done", done.status === 200 && !!done.json.data.completedAt);
}

// ---------- Req 7: PDF export ----------
{
  const res = await fetch(`${BASE}/api/pets/${petC.id}/export`, { headers: { Cookie: [...C.c.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } });
  const bytes = Buffer.from(await res.arrayBuffer());
  check("REQ-7", "owner downloads a PDF health record", res.status === 200 && res.headers.get("content-type") === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-", `${bytes.length} bytes`);
  check("REQ-7", "other users cannot export it", (await D.c.get(`/api/pets/${petC.id}/export`)).status === 404);
}

// ---------- Req 6: transfer on adoption ----------
{
  const inq = await D.c.post(`/api/adoption/${listC.id}/inquiries`, { message: "We would love to give Rex a forever home in Kandy." });
  const notOwner = await D.c.post(`/api/adoption/${listC.id}/complete`, { inquiryId: inq.json.data.id });
  check("REQ-6", "only the owner can complete an adoption", notOwner.status === 404);
  const r = await C.c.post(`/api/adoption/${listC.id}/complete`, { inquiryId: inq.json.data.id });
  check("REQ-6", "owner completes adoption", r.status === 200, String(r.status));
  const dPets = (await D.c.get("/api/pets")).json.data;
  const cPets = (await C.c.get("/api/pets")).json.data;
  check("REQ-6", "pet profile moved to the adopter (with records)", dPets.some((p) => p.id === petC.id && p.allergies[0] === "chicken") && !cPets.some((p) => p.id === petC.id));
  check("REQ-6", "adopted listing is no longer public", !(await new Client().get("/api/adoption")).json.data.some((l) => l.id === listC.id));
  check("REQ-6", "reminders moved too", (await D.c.get(`/api/pets/${petC.id}/reminders`)).json?.data?.length >= 1);
}

// ---------- Req 8 / 10: assistant with photos ----------
{
  const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex").toString("base64");
  const ok = await new Client().post("/api/assistant", { message: "Is this rash normal?", images: [{ mimeType: "image/png", data: png }] });
  check("REQ-10", "assistant accepts a photo", ok.status === 200 && !!ok.json.data.reply, ok.json?.data?.source);
  const fake = await new Client().post("/api/assistant", { message: "look", images: [{ mimeType: "image/png", data: Buffer.from("not an image").toString("base64") }] });
  check("REQ-10", "a non-image file is rejected", fake.status === 400);
  const four = await new Client().post("/api/assistant", { message: "look", images: Array(4).fill({ mimeType: "image/png", data: png }) });
  check("REQ-10", "more than 3 photos rejected", four.status === 400);
  const urgent = await new Client().post("/api/assistant", { message: "my dog ate rat poison", images: [{ mimeType: "image/png", data: png }] });
  check("REQ-8", "urgent message answered by rules, never by AI", urgent.json?.data?.level === "urgent" && urgent.json.data.source === "rules");
}

// ---------- Req 9: home feed ----------
{
  const f = await new Client().get("/api/feed?species=DOG&city=Colombo&interests=adopt,care");
  const d = f.json?.data;
  check("REQ-9", "feed follows the visitor's answers", f.status === 200 && d.listings.every((l) => l.pet.species === "DOG") && d.providers.length >= 1 && d.products.length === 0, `${d?.listings.length} listings, ${d?.providers.length} providers`);
  const mine = await D.c.get("/api/feed");
  check("REQ-9", "signed-in user's feed is based on their pets", mine.json?.data?.basedOn === "your pets");
}

// ---------- Req 2: orders & PayHere ----------
{
  const product = (await new Client().get("/api/products")).json.data[0];
  const shipping = { firstName: "Q", lastName: "A", phone: "0771234567", address: "1 Test Road", city: "Colombo" };
  check("REQ-2", "checkout needs sign-in", (await new Client().post("/api/orders", { items: [{ productId: product.id, quantity: 1 }], shipping })).status === 401);
  const o = await D.c.post("/api/orders", { items: [{ productId: product.id, quantity: 2, priceMinor: 1 }], shipping });
  const f = o.json?.data?.checkout?.fields;
  check("REQ-2", "order uses server prices", o.status === 201 && f.amount === (product.priceMinor * 2 / 100).toFixed(2), f?.amount);
  const crypto = await import("node:crypto");
  const md5 = (s) => crypto.createHash("md5").update(s).digest("hex").toUpperCase();
  const secret = process.env.PAYHERE_MERCHANT_SECRET;
  check("REQ-2", "checkout hash matches PayHere's formula", f.hash === md5(f.merchant_id + f.order_id + f.amount + f.currency + md5(secret)));
  const notify = (status, sig) => fetch(`${BASE}/api/payments/payhere/notify`, { method: "POST", body: new URLSearchParams({ merchant_id: f.merchant_id, order_id: f.order_id, payment_id: "320000000", payhere_amount: f.amount, payhere_currency: f.currency, status_code: status, md5sig: sig ?? md5(f.merchant_id + f.order_id + f.amount + f.currency + status + md5(secret)) }) });
  check("REQ-2", "forged payment notification rejected", (await notify("2", "BADSIG")).status === 400);
  const stockBefore = (await db.query(`SELECT "stockQuantity" FROM "Product" WHERE id=$1`, [product.id])).rows[0].stockQuantity;
  await notify("2"); await notify("2");
  const order = (await D.c.get("/api/orders")).json.data.find((x) => x.id === f.order_id);
  const stockAfter = (await db.query(`SELECT "stockQuantity" FROM "Product" WHERE id=$1`, [product.id])).rows[0].stockQuantity;
  check("REQ-2", "signed notification marks order PAID once (stock -2)", order?.status === "PAID" && stockBefore - stockAfter === 2, `${order?.status}, stock ${stockBefore}→${stockAfter}`);
}

// ---------- Contact / support form ----------
{
  const good = { name: "Nimal Perera", email: `qa-contact-${run}@example.test`, topic: "Question", message: "Hello, how do I add my cat to the pet list?" };
  const anon = new Client();
  const r = await anon.post("/api/contact", good);
  check("CONTACT", "visitor can send a message (201)", r.status === 201 && r.json?.data?.received === true, String(r.status));
  check("CONTACT", "message is saved in the database", (await db.query(`SELECT 1 FROM "ContactMessage" WHERE email=$1`, [good.email])).rowCount === 1);
  check("CONTACT", "bad email rejected (400)", (await new Client().post("/api/contact", { ...good, email: "nope" })).status === 400);
  check("CONTACT", "too-short message rejected (400)", (await new Client().post("/api/contact", { ...good, message: "hi" })).status === 400);
  check("CONTACT", "unknown topic rejected (400)", (await new Client().post("/api/contact", { ...good, topic: "<script>" })).status === 400);
  check("CONTACT", "visitors cannot read messages (403)", (await anon.get("/api/admin/messages")).status === 403);
  check("CONTACT", "normal owner cannot read messages (403)", (await C.c.get("/api/admin/messages")).status === 403);
  const list = await E.c.get("/api/admin/messages");
  const mine = list.json?.data?.find((m) => m.email === good.email);
  check("CONTACT", "admin sees the message", list.status === 200 && !!mine);
  check("CONTACT", "visitors cannot mark done (403)", (await anon.post("/api/admin/messages", { id: mine?.id ?? "x" })).status === 403);
  const done = await E.c.post("/api/admin/messages", { id: mine?.id ?? "x" });
  const after = await E.c.get("/api/admin/messages");
  check("CONTACT", "admin marks it done → leaves the open list", done.status === 200 && !after.json.data.some((m) => m.id === mine?.id));
  const spam = new Client(); let last = 0;
  for (let i = 0; i < 7; i++) last = (await spam.post("/api/contact", good)).status;
  check("CONTACT", "spamming the form is rate-limited (429)", last === 429, String(last));
}

await db.end();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
