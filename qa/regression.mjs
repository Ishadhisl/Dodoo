// Regression checks for the QA-report fixes (D-02 … D-21).
// Needs: a running Dodoo server (BASE), Mailpit (MAILPIT) and a THROW-AWAY database (DATABASE_URL)
// that the server uses. It creates test users and publishes a listing directly in that database.
//
//   BASE=http://localhost:3100 DATABASE_URL=postgresql://…/dodoo_qa node qa/regression.mjs
import pg from "pg";
import sharp from "sharp";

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
      headers: { Origin: BASE, "x-forwarded-for": this.ip, ...(body !== undefined && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...headers },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body)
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

// ---------- D-05 a private pet can no longer be turned into an adoption ad; listings come from the Rehome form ----------
const jpeg = await sharp({ create: { width: 200, height: 150, channels: 3, background: "#88aa44" } }).jpeg().toBuffer();
{
  const old = await A.c.post("/api/adoption", { petId: pet.id, title: "Tom needs a home", story: "A very good and gentle companion looking for a loving family.", city: "Colombo", countryCode: "LK" });
  check("D-05", "the old 'list my private pet' route is gone (405)", old.status === 405 || old.status === 404, String(old.status));
}
const listing = await (async () => {
  const fd = new FormData();
  fd.append("data", JSON.stringify({ name: "Tom (rehome)", species: "DOG", sex: "MALE", breed: "Beagle", weightKg: 9.5, birthYear: 2023, birthMonth: 3, birthDay: null, title: "Tom needs a home", story: "A very good and gentle companion looking for a loving family.", adoptionDetails: null, city: "Colombo", contactPhone: "071 906 2507", neutered: "YES", vaccinated: "YES", consent: true }));
  fd.append("photos", new File([jpeg], "tom.jpg", { type: "image/jpeg" }));
  const r = await A.c.req("POST", "/api/rehome", fd);
  check("D-05", "a listing is created by the Rehome form (201, PENDING_REVIEW)", r.status === 201 && r.json?.data?.status === "PENDING_REVIEW", String(r.status));
  return r.json.data;
})();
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

// ---------- D-05 archive / withdraw ----------
{
  await A.c.del(`/api/pets/${pet.id}`);
  const stillThere = await new Client().get("/api/adoption");
  check("D-05", "archiving the private pet does not touch the separate rehome listing", stillThere.json.data.some((l) => l.id === listing.id));
  await A.c.del(`/api/adoption/${listing.id}`);
  const list = await new Client().get("/api/adoption");
  check("D-05", "withdrawing the listing removes it from the public adoption list", !list.json.data.some((l) => l.id === listing.id));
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
  const hours = JSON.stringify({ mon: "08:00-20:00", tue: "08:00-20:00", wed: "08:00-20:00", thu: "08:00-20:00", fri: "08:00-20:00", sat: "09:00-17:00", sun: "Closed" });
  for (const [i, [name, address, city, lat, lng]] of [["QA Paws Clinic", "12 Example Mawatha, Colombo 00700", "Colombo", 6.9061, 79.8653], ["QA Colombo Fort Vets", "5 Test Street, Colombo 00100", "Colombo", 6.9344, 79.8428], ["QA Kandy Vets", "9 Demo Road, Kandy 20000", "Kandy", 7.2906, 80.6337]].entries())
    await db.query(`INSERT INTO "Provider" (id, name, type, address, city, "countryCode", phone, services, "openingHours", latitude, longitude, "verifiedAt", "isActive", "updatedAt") VALUES ($1,$2,'VETERINARY',$3,$4,'LK','+94 11 000 000'||$5,ARRAY['Check-ups'],$6::jsonb,$7,$8,now(),true,now()) ON CONFLICT (id) DO NOTHING`, [`qa-reg-provider-${i}`, name, address, city, String(i), hours, lat, lng]);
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
const listC = await (async () => {
  const fd = new FormData();
  fd.append("data", JSON.stringify({ name: "Rex (rehome)", species: "DOG", sex: "MALE", breed: null, weightKg: null, birthYear: 2022, birthMonth: 6, birthDay: null, title: "Rex needs a home", story: "Rex is a calm and friendly dog who loves walks and naps.", adoptionDetails: null, city: "Kandy", contactPhone: "0771234567", neutered: "UNSURE", vaccinated: "UNSURE", consent: true }));
  fd.append("photos", new File([jpeg], "rex.jpg", { type: "image/jpeg" }));
  return (await C.c.req("POST", "/api/rehome", fd)).json.data;
})();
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
  const movedId = (await db.query(`SELECT "petId" FROM "AdoptionListing" WHERE id=$1`, [listC.id])).rows[0].petId;
  const dPets = (await D.c.get("/api/pets")).json.data;
  const cPets = (await C.c.get("/api/pets")).json.data;
  check("REQ-6", "the rehomed animal moved to the adopter as a normal private pet", dPets.some((p) => p.id === movedId) && !cPets.some((p) => p.id === movedId));
  check("REQ-6", "the owner's private profile (with its health records) stays with the owner", cPets.some((p) => p.id === petC.id && p.allergies[0] === "chicken") && !dPets.some((p) => p.id === petC.id));
  check("REQ-6", "adopted listing is no longer public", !(await new Client().get("/api/adoption")).json.data.some((l) => l.id === listC.id));
  check("REQ-6", "the adopter cannot see the owner's private reminders (404)", (await D.c.get(`/api/pets/${petC.id}/reminders`)).status === 404);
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

// ---------- Req 2: orders, delivery, stock & PayHere ----------
{
  const crypto = await import("node:crypto");
  const md5 = (x) => crypto.createHash("md5").update(x).digest("hex").toUpperCase();
  const secret = process.env.PAYHERE_MERCHANT_SECRET;
  const F = await verifiedUser("ShopperF");
  // A fresh throw-away database has no shop products (the real seed is never run), so create one.
  for (let n = 0; n < 4; n++) await db.query(`INSERT INTO "Product" (id, slug, name, description, category, currency, "priceMinor", "stockQuantity", "isPublished", "updatedAt") VALUES ($1,$1,$2,'Regression test product','Food','LKR',250000,100,true,now()) ON CONFLICT (id) DO UPDATE SET "stockQuantity"=100, "isPublished"=true`, [`qa-reg-product-${run}-${n}`, `Regression Treats ${n}`]);
  const products = (await new Client().get("/api/products")).json.data;
  const product = products.find((p) => p.id === `qa-reg-product-${run}-0`) ?? products[0];
  const shipping = { firstName: "Q", lastName: "A", phone: "077 123 4567", address: "1 Test Road", district: "Colombo", city: "Colombo" };
  const stockOf = async (id) => (await db.query(`SELECT "stockQuantity" FROM "Product" WHERE id=$1`, [id])).rows[0].stockQuantity;
  const orderBody = (qty, over = {}, id = product.id) => ({ items: [{ productId: id, quantity: qty, priceMinor: 1 }], shipping: { ...shipping, ...over } });
  const notify = (f, status = "2", sig) => fetch(`${BASE}/api/payments/payhere/notify`, { method: "POST", body: new URLSearchParams({ merchant_id: f.merchant_id, order_id: f.order_id, payment_id: "pay-" + f.order_id, payhere_amount: f.amount, payhere_currency: f.currency, status_code: status, md5sig: sig ?? md5(f.merchant_id + f.order_id + f.amount + f.currency + status + md5(secret)) }) });

  await db.query(`UPDATE "DeliveryRate" SET active=true, "feeMinor"=NULL`);
  check("REQ-2", "checkout needs sign-in (401)", (await new Client().post("/api/orders", orderBody(1))).status === 401);
  check("REQ-2", "delivery rates list the 25 districts", (await new Client().get("/api/delivery-rates")).json.data.length === 25);
  for (const bad of ["0112345678", "12345", "+94 66 123 4567", "07712345"]) check("REQ-2", `bad mobile "${bad}" rejected (400)`, (await F.c.post("/api/orders", orderBody(1, { phone: bad }))).status === 400);
  check("REQ-2", "unknown district rejected (400)", (await F.c.post("/api/orders", orderBody(1, { district: "Atlantis" }))).status === 400);
  await db.query(`UPDATE "DeliveryRate" SET active=false WHERE district='Jaffna'`);
  check("REQ-2", "inactive district rejected (400)", (await F.c.post("/api/orders", orderBody(1, { district: "Jaffna" }))).status === 400);
  check("REQ-2", "inactive district hidden from the list", !(await new Client().get("/api/delivery-rates")).json.data.some((r) => r.district === "Jaffna"));
  await db.query(`UPDATE "DeliveryRate" SET active=true WHERE district='Jaffna'`);
  await db.query(`UPDATE "DeliveryRate" SET "feeMinor"=35000 WHERE district='Kandy'`);

  // normal order: server prices + district fee + reservation
  const before = await stockOf(product.id);
  const o = await D.c.post("/api/orders", orderBody(2, { district: "Kandy" }));
  const f = o.json?.data?.checkout?.fields;
  check("REQ-2", "order uses server prices and FREE delivery (a district fee in the database is ignored)", o.status === 201 && f.amount === ((product.priceMinor * 2) / 100).toFixed(2) && o.json.data.shippingMinor === 0, f?.amount);
  const row = (await db.query(`SELECT "stockReserved","shippingAddress", ("expiresAt" > now() + interval '25 minutes' AND "expiresAt" < now() + interval '31 minutes') AS window FROM "Order" WHERE id=$1`, [f.order_id])).rows[0];
  check("REQ-2", "checkout does NOT take or reserve stock (it leaves the shelf only after payment); the unpaid order has a 30-minute tidy-up window", !row.stockReserved && (await stockOf(product.id)) === before && row.window);
  check("REQ-2", "phone stored as +94 number with district", row.shippingAddress.phone === "+94771234567" && row.shippingAddress.district === "Kandy");
  check("REQ-2", "checkout hash matches PayHere's formula", f.hash === md5(f.merchant_id + f.order_id + f.amount + f.currency + md5(secret)));
  check("REQ-2", "forged payment notification rejected", (await notify(f, "2", "BADSIG")).status === 400);
  await notify(f); await notify(f);
  const paid = (await D.c.get("/api/orders")).json.data.find((x) => x.id === f.order_id);
  check("REQ-2", "signed notification marks order PAID once, stock not decremented twice", paid?.status === "PAID" && (await stockOf(product.id)) === before - 2, `${paid?.status}, stock ${before}→${await stockOf(product.id)}`);

  // last unit cannot be bought twice
  const last = products[1];
  await db.query(`UPDATE "Product" SET "stockQuantity"=1 WHERE id=$1`, [last.id]);
  const race = await Promise.all([C.c.post("/api/orders", orderBody(1, {}, last.id)), D.c.post("/api/orders", orderBody(1, {}, last.id))]);
  const codes = race.map((r) => r.status).sort();
  check("REQ-2", "two orders for the last unit can both be created (nothing is reserved); stock is untouched until someone pays", codes[0] === 201 && codes[1] === 201 && (await stockOf(last.id)) === 1, codes.join(","));

  // expiry: cancel unpaid order, give stock back; late payment still counts
  const winner = race.find((r) => r.status === 201).json.data.checkout.fields;
  const cron = (auth) => fetch(`${BASE}/api/cron/orders`, { headers: auth ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {} });
  check("REQ-2", "order-expiry job needs the secret (401)", (await cron(false)).status === 401);
  await db.query(`UPDATE "Order" SET "expiresAt"=now()-interval '1 minute' WHERE id=$1`, [winner.order_id]);
  const swept = await (await cron(true)).json();
  const gone = (await db.query(`SELECT status,"stockReserved" FROM "Order" WHERE id=$1`, [winner.order_id])).rows[0];
  check("REQ-2", "expired unpaid order is cancelled; stock was never touched (still 1)", swept.data.cancelled >= 1 && gone.status === "CANCELLED" && !gone.stockReserved && (await stockOf(last.id)) === 1, JSON.stringify(swept));
  await notify(winner);
  const late = (await db.query(`SELECT status FROM "Order" WHERE id=$1`, [winner.order_id])).rows[0];
  check("REQ-2", "a late payment on an expired order is still recorded as PAID", late.status === "PAID" && (await stockOf(last.id)) === 0);
  await db.query(`UPDATE "Product" SET "stockQuantity"=50 WHERE id=$1`, [last.id]);
}

// ---------- Opening hours, Poya days, holidays, closures ----------
{
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date());
  const allDays = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, "08:00-20:00"]));
  const body = { name: "QA Hours Clinic", type: "VETERINARY", address: "1 Clinic Road, Kurunegala", city: "Kurunegalaqa", latitude: 7.4863, longitude: 80.3647, hours: allDays, closedOnPoya: true, closedOnPublicHolidays: true };
  const status = async () => ((await new Client().get("/api/care-centers?q=Kurunegalaqa")).json.data.find((x) => x.name === "QA Hours Clinic"))?.openNow?.label ?? "";
  check("HOURS", "visitors cannot add a care center (401)", (await new Client().post("/api/admin/providers", body)).status === 401);
  check("HOURS", "normal owner cannot add a care center (403)", (await C.c.post("/api/admin/providers", body)).status === 403);
  check("HOURS", "close-before-open hours rejected (400)", (await E.c.post("/api/admin/providers", { ...body, hours: { ...allDays, mon: "20:00-20:00" } })).status === 400);
  check("HOURS", "impossible time rejected (400)", (await E.c.post("/api/admin/providers", { ...body, hours: { ...allDays, mon: "25:00-26:00" } })).status === 400);
  const made = await E.c.post("/api/admin/providers", body);
  const id = made.json?.data?.id;
  check("HOURS", "admin adds a care center with structured hours", made.status === 201 && !!id);
  const row = (await db.query(`SELECT "closedOnPoya","closedOnPublicHolidays","openingHours" FROM "Provider" WHERE id=$1`, [id])).rows[0];
  check("HOURS", "Poya / public-holiday flags and hours saved", row.closedOnPoya && row.closedOnPublicHolidays && row.openingHours.tue === "08:00-20:00");
  check("HOURS", "non-staff cannot edit (403)", (await C.c.patch(`/api/admin/providers/${id}`, { phone: "0112223334" })).status === 403);
  const edit = await E.c.patch(`/api/admin/providers/${id}`, { phone: "0112223334" });
  const kept = (await db.query(`SELECT phone,"closedOnPoya","openingHours" FROM "Provider" WHERE id=$1`, [id])).rows[0];
  check("HOURS", "PATCH edits only what was sent (flags and hours untouched)", edit.status === 200 && kept.phone === "0112223334" && kept.closedOnPoya === true && kept.openingHours.mon === "08:00-20:00");

  check("HOURS", "holiday API is staff-only (403)", (await C.c.post("/api/admin/holidays", { date: today, name: "x", kind: "POYA" })).status === 403);
  check("HOURS", "fake date rejected (400)", (await E.c.post("/api/admin/holidays", { date: "2026-02-31", name: "Nope", kind: "POYA" })).status === 400);
  const before = await status();
  check("HOURS", "normal day: not closed for a holiday", !/Poya|holiday|Temporarily/.test(before), before);
  const poya = await E.c.post("/api/admin/holidays", { date: today, name: "QA Full Moon Poya Day", kind: "POYA" });
  check("HOURS", "Poya today -> 'Closed today - Poya day'", poya.status === 201 && (await status()) === "Closed today - Poya day", await status());
  await E.c.patch(`/api/admin/providers/${id}`, { closedOnPoya: false });
  check("HOURS", "centre that does not close on Poya stays on normal hours", !/Poya/.test(await status()));
  await E.c.patch(`/api/admin/providers/${id}`, { closedOnPoya: true });
  check("HOURS", "admin deletes a holiday (non-staff cannot)", (await C.c.req("DELETE", `/api/admin/holidays/${poya.json.data.id}`)).status === 403 && (await E.c.req("DELETE", `/api/admin/holidays/${poya.json.data.id}`)).status === 200);
  const pub = await E.c.post("/api/admin/holidays", { date: today, name: "QA Public Day", kind: "PUBLIC" });
  check("HOURS", "public holiday today -> 'Closed today - public holiday'", /^Closed today - public holiday/.test(await status()), await status());
  await E.c.req("DELETE", `/api/admin/holidays/${pub.json.data.id}`);
  const hol = (await E.c.get("/api/admin/holidays")).json;
  check("HOURS", "warning shown when a year has no Poya dates", hol.warnings.length >= 1);

  const closure = await E.c.post("/api/admin/closures", { providerId: id, startDate: today, endDate: null, reason: "Renovation" });
  check("HOURS", "closure until further notice -> 'Temporarily closed'", closure.status === 201 && (await status()) === "Temporarily closed - Renovation", await status());
  check("HOURS", "end date before start date rejected (400)", (await E.c.post("/api/admin/closures", { providerId: id, startDate: today, endDate: "2020-01-01", reason: "Bad" })).status === 400);
  check("HOURS", "closures are staff-only (403)", (await C.c.post("/api/admin/closures", { providerId: id, startDate: today, reason: "Nope" })).status === 403);
  check("HOURS", "admin deletes a closure", (await E.c.req("DELETE", `/api/admin/closures/${closure.json.data.id}`)).status === 200);
  const custom = await E.c.post("/api/admin/closures", { providerId: id, startDate: today, endDate: today, reason: "Short day", customHours: "00:00-23:59" });
  check("HOURS", "closure with special hours -> open with that reason", /special hours: Short day/.test(await status()), await status());
  await E.c.req("DELETE", `/api/admin/closures/${custom.json.data.id}`);
  check("HOURS", "after deleting the closures the normal status returns", !/Temporarily|special|Poya/.test(await status()), await status());
}

// ---------- Photo upload, admin product / order / delivery management ----------
await (await import("./admin-extras.mjs")).run({ check, db, BASE, mailsTo: mails, E, C, D, verifiedUser });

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
  check("CONTACT", "visitors cannot read messages (401)", (await anon.get("/api/admin/messages")).status === 401);
  check("CONTACT", "normal owner cannot read messages (403)", (await C.c.get("/api/admin/messages")).status === 403);
  const list = await E.c.get("/api/admin/messages");
  const mine = list.json?.data?.find((m) => m.email === good.email);
  check("CONTACT", "admin sees the message", list.status === 200 && !!mine);
  check("CONTACT", "visitors cannot mark done (401)", (await anon.post("/api/admin/messages", { id: mine?.id ?? "x" })).status === 401);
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
