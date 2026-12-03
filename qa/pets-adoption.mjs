// QA for pets & adoption: private pet profiles, the separate "Rehome a pet" listing, moderation, privacy and attacks.
// Needs: a running Dodoo server (BASE), Mailpit (MAILPIT) and a THROW-AWAY database (DATABASE_URL) that the server uses.
//
//   BASE=http://localhost:3100 DATABASE_URL=postgresql://…/dodoo_qa UPLOAD_DIR=./data/qa-uploads node qa/pets-adoption.mjs
import pg from "pg";
import sharp from "sharp";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const BASE = process.env.BASE ?? "http://localhost:3100";
const MAILPIT = process.env.MAILPIT ?? "http://localhost:8025";
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./data/qa-uploads";
if (!process.env.DATABASE_URL || !/qa|test/i.test(process.env.DATABASE_URL)) {
  console.error("Set DATABASE_URL to a throw-away QA/test database (its name must contain 'qa' or 'test').");
  process.exit(2);
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

const run = Date.now().toString(36);
const results = [];
const check = (id, name, ok, detail = "") => { results.push({ id, name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? `  (${detail})` : ""}`); };
let ipCounter = 1;
const newIp = () => `10.88.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resetLimits = () => db.query(`DELETE FROM "RateLimit" WHERE key LIKE 'app:%'`);
const filesOnDisk = () => (existsSync(UPLOAD_DIR) ? readdirSync(UPLOAD_DIR).length : 0);

class Client {
  constructor(ip = newIp()) { this.ip = ip; this.cookies = new Map(); }
  async req(method, p, body, headers = {}) {
    const res = await fetch(BASE + p, {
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
  del(p, b) { return this.req("DELETE", p, b); }
}

async function latestLink(to, pattern) {
  for (let i = 0; i < 25; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()).messages ?? [];
    for (const m of list) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      const hit = [...(full.HTML || "").matchAll(/href="([^"]+)"/g)].map((x) => x[1].replace(/&amp;/g, "&")).find((l) => pattern.test(l));
      if (hit) return hit;
    }
    await sleep(300);
  }
  return null;
}
async function verifiedUser(name, role) {
  const email = `qa-${name.toLowerCase().replace(/\W/g, "")}-${run}@example.test`;
  const c = new Client();
  await c.post("/api/auth/sign-up/email", { name, email, password: "Passw0rd!QA", callbackURL: BASE });
  const link = await latestLink(email, /verify-email/);
  if (link) await fetch(link.replace(/^https?:\/\/[^/]+/, BASE), { redirect: "manual", headers: { "x-forwarded-for": c.ip } });
  if (role) await db.query(`UPDATE "User" SET role=$1 WHERE email=$2`, [role, email]);
  const s = await c.post("/api/auth/sign-in/email", { email, password: "Passw0rd!QA" });
  if (s.status !== 200) throw new Error(`Could not sign in ${email}: ${s.status} ${s.text}`);
  const row = (await db.query(`SELECT id FROM "User" WHERE email=$1`, [email])).rows[0];
  return { c, email, id: row.id, name };
}

// ---- test images ----
const raw = (w, h, color) => ({ create: { width: w, height: h, channels: 3, background: color } });
const jpeg = await sharp(raw(300, 200, "#c0a060")).jpeg().toBuffer();
const png = await sharp(raw(300, 200, "#60a0c0")).png().toBuffer();
const webp = await sharp(raw(300, 200, "#a060c0")).webp().toBuffer();
const file = (buf, name, type) => new File([buf], name, { type });
const filesForm = (field, files) => { const fd = new FormData(); for (const f of files) fd.append(field, f); return fd; };
const goodJpg = (n = "a.jpg") => file(jpeg, n, "image/jpeg");

const RE_DATA = (over = {}) => ({
  name: "Bruno", species: "DOG", sex: "MALE", breed: "Mixed", weightKg: 12.5, birthYear: 2024, birthMonth: 3, birthDay: null,
  title: "Bruno needs a loving family", story: "Bruno is a gentle two year old who loves long walks and gets on well with children.", adoptionDetails: "Please bring a family member to meet him first.",
  city: "Colombo", contactPhone: "071 906 2507", neutered: "YES", vaccinated: "UNSURE", consent: true, ...over
});
const rehome = (client, data, photos = [goodJpg()]) => { const fd = new FormData(); fd.append("data", typeof data === "string" ? data : JSON.stringify(data)); for (const p of photos) fd.append("photos", p); return client.req("POST", "/api/rehome", fd); };

// ---------------------------------------------------------------- users
const OWNER_NAME = "Zorbathan Quillfeather";
const A = await verifiedUser(OWNER_NAME);
const B = await verifiedUser("Adopter Bee");
const ADMIN = await verifiedUser("Staff Admin", "ADMIN");

// ================================================================ PETS (private profiles)
{
  const anon = new Client();
  const r1 = await anon.get("/api/pets"), r2 = await anon.post("/api/pets", { name: "x", species: "DOG" });
  check("PET-01", "anonymous list/create pets -> 401", r1.status === 401 && r2.status === 401, `${r1.status}/${r2.status}`);

  const ok = await A.c.post("/api/pets", { name: "Milo", species: "DOG", breed: "Beagle", sex: "MALE", weightKg: 12.5, birthDate: "2022-05-01T00:00:00.000Z", description: "Loves tennis balls" });
  check("PET-02", "valid pet created (201)", ok.status === 201 && !!ok.json?.data?.id, String(ok.status));
  var milo = ok.json?.data;

  const future = new Date(Date.now() + 86_400_000 * 30).toISOString();
  const old = new Date(Date.now() - 86_400_000 * 366 * 41).toISOString();
  const cases = [
    ["empty name", { name: "" }, "name"], ["81-char name", { name: "x".repeat(81) }, "name"], ["html in name", { name: "<img src=x onerror=alert(1)>" }, "name"],
    ["bad species", { species: "HORSE" }, "species"], ["future birth date", { birthDate: future }, "birthDate"], ["birth date 41 years ago", { birthDate: old }, "birthDate"],
    ["weight 0", { weightKg: 0 }, "weightKg"], ["weight -1", { weightKg: -1 }, "weightKg"], ["weight 501", { weightKg: 501 }, "weightKg"], ["weight 'abc'", { weightKg: "abc" }, "weightKg"], ["weight 3 decimals", { weightKg: 1.234 }, "weightKg"],
    ["description 4001 chars", { description: "x".repeat(4001) }, "description"], ["unknown extra key", { bogus: "x" }, "bogus"]
  ];
  for (const [label, over, key] of cases) {
    const r = await A.c.post("/api/pets", { name: "Valid", species: "DOG", ...over });
    check("PET-03", `create rejects ${label} with fields.${key}`, r.status === 400 && typeof r.json?.fields?.[key] === "string", `${r.status} ${JSON.stringify(r.json?.fields)}`);
  }

  const list = await A.c.get("/api/pets");
  check("PET-04", "list has the pet with photos[]", list.status === 200 && list.json.data.some((p) => p.id === milo.id && Array.isArray(p.photos)));

  const upd = await A.c.patch(`/api/pets/${milo.id}`, { name: "Milo II", species: "CAT", breed: "Siamese", sex: "FEMALE", birthDate: "2021-01-02T00:00:00.000Z", weightKg: 4.25, description: "Now a cat" });
  const get = await A.c.get(`/api/pets/${milo.id}`);
  check("PET-05", "PATCH updates name, species, breed, sex, birth date, weight, description", upd.status === 200 && get.json?.data?.name === "Milo II" && get.json.data.species === "CAT" && get.json.data.sex === "FEMALE" && Number(get.json.data.weightKg) === 4.25 && get.json.data.description === "Now a cat");
  const badUpd = await A.c.patch(`/api/pets/${milo.id}`, { weightKg: 900, name: "" });
  check("PET-06", "PATCH validates (fields for name + weightKg)", badUpd.status === 400 && !!badUpd.json?.fields?.name && !!badUpd.json?.fields?.weightKg, JSON.stringify(badUpd.json?.fields));
  const emptyUpd = await A.c.patch(`/api/pets/${milo.id}`, {});
  check("PET-06b", "PATCH with nothing to change -> 400", emptyUpd.status === 400);

  const bGet = await B.c.get(`/api/pets/${milo.id}`), bPatch = await B.c.patch(`/api/pets/${milo.id}`, { name: "Hacked" }), bDel = await B.c.del(`/api/pets/${milo.id}`);
  const stillMilo = await A.c.get(`/api/pets/${milo.id}`);
  check("PET-07", "another user cannot read, edit or archive my pet (404)", bGet.status === 404 && bPatch.status === 404 && bDel.status === 404 && stillMilo.json?.data?.name === "Milo II", `${bGet.status}/${bPatch.status}/${bDel.status}`);

  const arch = await A.c.del(`/api/pets/${milo.id}`), arch2 = await A.c.del(`/api/pets/${milo.id}`);
  const afterList = await A.c.get("/api/pets");
  check("PET-08", "archive works once, second archive -> 404, gone from list", arch.status === 200 && arch2.status === 404 && !afterList.json.data.some((p) => p.id === milo.id), `${arch.status}/${arch2.status}`);
}

// ================================================================ PHOTOS on a private pet
{
  await resetLimits();
  const pet = (await A.c.post("/api/pets", { name: "Photo Pet", species: "DOG" })).json.data;
  const up = (f) => A.c.req("POST", `/api/pets/${pet.id}/photo`, filesForm("file", [f]));
  const r1 = await up(file(jpeg, "a.jpg", "image/jpeg")), r2 = await up(file(png, "b.png", "image/png")), r3 = await up(file(webp, "c.webp", "image/webp"));
  check("PHO-01", "JPEG, PNG and WebP photos accepted (201)", r1.status === 201 && r2.status === 201 && r3.status === 201, `${r1.status}/${r2.status}/${r3.status}`);
  const photos = r3.json?.data?.photos ?? [];
  const media = photos[0] ? await fetch(BASE + photos[0]) : null;
  check("PHO-02", "uploaded photo is served as image/webp with nosniff", !!media && media.status === 200 && media.headers.get("content-type") === "image/webp" && media.headers.get("x-content-type-options") === "nosniff", media ? `${media.status} ${media.headers.get("content-type")}` : "no url");

  const fakeJpg = await up(file(Buffer.from("this is just text, not a photo"), "evil.jpg", "image/jpeg"));
  const exe = await up(file(Buffer.concat([Buffer.from("MZ"), Buffer.alloc(2000, 7)]), "setup.jpg", "image/jpeg"));
  const svg = await up(file(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), "x.svg", "image/svg+xml"));
  const big = await up(file(Buffer.concat([jpeg, Buffer.alloc(6 * 1024 * 1024, 1)]), "big.jpg", "image/jpeg"));
  check("PHO-03", "text renamed .jpg, an .exe renamed .jpg and an SVG are rejected (4xx)", [fakeJpg, exe, svg].every((r) => r.status >= 400 && r.status < 500), `${fakeJpg.status}/${exe.status}/${svg.status}`);
  check("PHO-04", "a 6 MB file is rejected (413)", big.status === 413 || big.status === 400, String(big.status));

  await up(goodJpg("d.jpg")); await up(goodJpg("e.jpg"));
  const sixth = await up(goodJpg("f.jpg"));
  check("PHO-05", "the 6th photo is refused (409)", sixth.status === 409, String(sixth.status));

  const before = (await A.c.get(`/api/pets/${pet.id}`)).json.data.photos;
  const del = await A.c.del(`/api/pets/${pet.id}/photo`, { url: before[0] });
  const delFile = path.join(UPLOAD_DIR, path.basename(before[0]));
  check("PHO-06", "owner can remove a photo (file deleted from disk)", del.status === 200 && del.json.data.photos.length === before.length - 1 && !existsSync(delFile), `${del.status}`);
  const bDel = await B.c.del(`/api/pets/${pet.id}/photo`, { url: before[1] });
  const unknown = await A.c.del(`/api/pets/${pet.id}/photo`, { key: "media/00000000-0000-0000-0000-000000000000.webp" });
  check("PHO-07", "removing someone else's photo or an unknown key -> 404", bDel.status === 404 && unknown.status === 404, `${bDel.status}/${unknown.status}`);
  const bUp = await B.c.req("POST", `/api/pets/${pet.id}/photo`, filesForm("file", [goodJpg()]));
  check("PHO-08", "another user cannot upload to my pet (404)", bUp.status === 404, String(bUp.status));
  const anonUp = await new Client().req("POST", `/api/pets/${pet.id}/photo`, filesForm("file", [goodJpg()]));
  check("PHO-09", "anonymous upload -> 401", anonUp.status === 401);
  const traversal = await fetch(BASE + "/media/..%2F..%2F.env");
  const traversal2 = await fetch(BASE + "/media/../.env");
  check("PHO-10", "/media path traversal returns 404", traversal.status === 404 && traversal2.status === 404, `${traversal.status}/${traversal2.status}`);
}

// ================================================================ REHOME form
let rehomed;  // first valid listing, used later
{
  await resetLimits();
  const anon = await rehome(new Client(), RE_DATA());
  check("REH-01", "anonymous rehome -> 401", anon.status === 401, String(anon.status));

  const g = goodJpg;
  const bad = [
    ["no photo", RE_DATA(), [], "photos"], ["6 photos", RE_DATA(), [g("1.jpg"), g("2.jpg"), g("3.jpg"), g("4.jpg"), g("5.jpg"), g("6.jpg")], "photos"],
    ["missing consent", RE_DATA({ consent: undefined }), [g()], "consent"], ["consent false", RE_DATA({ consent: false }), [g()], "consent"],
    ["landline phone", RE_DATA({ contactPhone: "0112345678" }), [g()], "contactPhone"], ["letters in phone", RE_DATA({ contactPhone: "call me" }), [g()], "contactPhone"],
    ["price in story (Rs.)", RE_DATA({ story: "Bruno is lovely. Adoption fee Rs. 5000 please, he is a very good dog indeed." }), [g()], "story"],
    ["price in title (LKR)", RE_DATA({ title: "Bruno for LKR 15000" }), [g()], "title"],
    ["price in details (රු)", RE_DATA({ adoptionDetails: "ගාස්තුව රු. 3000" }), [g()], "adoptionDetails"],
    ["digits in city", RE_DATA({ city: "Colombo 7" }), [g()], "city"], ["short title", RE_DATA({ title: "Hi" }), [g()], "title"], ["short story", RE_DATA({ story: "too short" }), [g()], "story"],
    ["bad species", RE_DATA({ species: "DRAGON" }), [g()], "species"], ["no sex chosen", RE_DATA({ sex: "" }), [g()], "sex"], ["no birth month", RE_DATA({ birthMonth: undefined }), [g()], "birthMonth"],
    ["future birth year", RE_DATA({ birthYear: new Date().getFullYear() + 1 }), [g()], "birthYear"], ["31 Feb", RE_DATA({ birthMonth: 2, birthDay: 31, birthYear: 2023 }), [g()], "birthDay"],
    ["unknown key", RE_DATA({ hack: true }), [g()], "hack"], ["html in name", RE_DATA({ name: "<b>x</b>" }), [g()], "name"], ["bad neutered", RE_DATA({ neutered: "MAYBE" }), [g()], "neutered"]
  ];
  for (const [label, data, photos, key] of bad) {
    const r = await rehome(A.c, data, photos);
    check("REH-02", `rejects ${label} with fields.${key}`, r.status === 400 && typeof r.json?.fields?.[key] === "string", `${r.status} ${JSON.stringify(r.json?.fields)?.slice(0, 120)}`);
    await resetLimits();
  }
  const notJson = await rehome(A.c, "not json at all");
  check("REH-03", "broken JSON in `data` -> 400 (no crash)", notJson.status === 400, String(notJson.status));
  await resetLimits();

  const filesBefore = filesOnDisk();
  const corrupt = await rehome(A.c, RE_DATA(), [g("ok1.jpg"), g("ok2.jpg"), file(Buffer.from("not an image"), "bad.jpg", "image/jpeg")]);
  check("REH-04", "one corrupt photo rejects the whole submit and leaves no orphan files", corrupt.status >= 400 && corrupt.status < 500 && filesOnDisk() === filesBefore, `${corrupt.status} files ${filesBefore}->${filesOnDisk()}`);
  const noListing = (await db.query(`SELECT count(*)::int AS n FROM "AdoptionListing" WHERE "ownerId"=$1`, [A.id])).rows[0].n;
  check("REH-05", "failed submits created no listing or pet", noListing === 0);
  await resetLimits();

  for (const phone of ["0719062507", "071 906 2507", "+94719062507", "071-906-2507"]) {
    const r = await rehome(A.c, RE_DATA({ contactPhone: phone }));
    const row = r.json?.data?.id ? (await db.query(`SELECT "contactPhone" FROM "AdoptionListing" WHERE id=$1`, [r.json.data.id])).rows[0] : null;
    check("REH-06", `phone "${phone}" stored as +94719062507`, r.status === 201 && row?.contactPhone === "+94719062507", `${r.status} ${row?.contactPhone}`);
    if (!rehomed && r.status === 201) rehomed = r.json.data;
  }
  const row = (await db.query(`SELECT l.status, p."profileKind", p."ownerId", cardinality(p."photoKeys") AS photos FROM "AdoptionListing" l JOIN "Pet" p ON p.id=l."petId" WHERE l.id=$1`, [rehomed.id])).rows[0];
  check("REH-07", "valid submit -> REHOME pet + PENDING_REVIEW listing with its photo", row.status === "PENDING_REVIEW" && row.profileKind === "REHOME" && row.ownerId === A.id && row.photos === 1, JSON.stringify(row));
  const audit = (await db.query(`SELECT metadata FROM "AuditLog" WHERE action='rehome.submitted' AND "resourceId"=$1`, [rehomed.id])).rows[0];
  check("REH-08", "AuditLog rehome.submitted records consent", audit?.metadata?.consent === true);
  const inMyPets = await A.c.get("/api/pets");
  check("REH-09", "the rehome animal (Bruno) never appears in My pets, only private pets do", inMyPets.status === 200 && !inMyPets.json.data.some((p) => p.name === "Bruno") && inMyPets.json.data.some((p) => p.name === "Photo Pet"), inMyPets.json.data.map((p) => p.name).join(","));

  await resetLimits();
  const U = await verifiedUser("Rate Limit Rita");
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await rehome(U.c, RE_DATA({ name: `Rita${i}` }))).status);
  check("REH-10", "5 submissions per hour allowed, the 6th -> 429", codes.slice(0, 5).every((c) => c === 201) && codes[5] === 429, codes.join(","));
}

// ================================================================ separation (the main bug)
await resetLimits();
const secret = { medical: "SECRETMEDICALNOTE", chip: "MICROCHIP99887766" };
{
  // A private pet that someone forced into a PUBLISHED listing (defence in depth through publicListingWhere)
  const priv = (await A.c.post("/api/pets", { name: "Privatissimo", species: "CAT", medicalNotes: secret.medical })).json.data;
  await db.query(`INSERT INTO "AdoptionListing" (id, "petId", "ownerId", status, title, story, city, "countryCode", "publishedAt", "updatedAt") VALUES ('forced-${run}', $1, $2, 'PUBLISHED', 'Forced listing', 'This listing was inserted directly into the database to test the public filter.', 'Colombo', 'LK', now(), now())`, [priv.id, A.id]);
  const pub = await new Client().get("/api/adoption"), feed = await new Client().get("/api/feed?interests=adopt"), home = await new Client().get("/");
  const leaked = (t) => /Privatissimo|Forced listing/.test(t);
  check("SEP-01", "a private (OWNED) pet never shows in /api/adoption, /api/feed or the landing page, even with a PUBLISHED row", !leaked(pub.text) && !leaked(feed.text) && !leaked(home.text), `${pub.status}/${feed.status}/${home.status}`);
  const inq = await B.c.post(`/api/adoption/forced-${run}/inquiries`, { message: "Hello! I would love to adopt this private cat please." });
  check("SEP-02", "inquiry on that forced listing is refused (404)", inq.status === 404, String(inq.status));
  const oldCreate = await A.c.post("/api/adoption", { petId: priv.id, title: "Please list it", story: "x".repeat(40), city: "Colombo", countryCode: "LK" });
  check("SEP-03", "old POST /api/adoption (petId) is gone (405/404)", oldCreate.status === 405 || oldCreate.status === 404, String(oldCreate.status));
  const adminApproveForced = await ADMIN.c.post(`/api/admin/listings/forced-${run}`, { decision: "approve" });
  check("SEP-04", "staff cannot approve a listing that was made from a private profile", adminApproveForced.status === 404 || adminApproveForced.status === 409, String(adminApproveForced.status));
  await db.query(`DELETE FROM "AdoptionListing" WHERE id=$1`, [`forced-${run}`]);
}

// lifecycle of a REHOME listing
const isPublic = async (title) => (await new Client().get("/api/adoption")).text.includes(title);
{
  const T = rehomed ? (await db.query(`SELECT title FROM "AdoptionListing" WHERE id=$1`, [rehomed.id])).rows[0].title : "";
  await db.query(`UPDATE "Pet" SET "medicalNotes"=$1, "microchipId"=$2 WHERE id=(SELECT "petId" FROM "AdoptionListing" WHERE id=$3)`, [secret.medical, secret.chip, rehomed.id]);
  check("LIF-01", "a pending REHOME listing is not public", !(await isPublic(T)));
  const nonStaff = await B.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "approve" }), anonStaff = await new Client().get("/api/admin/listings");
  const bList = await B.c.get("/api/admin/listings");
  check("LIF-02", "non-staff gets 403 and anonymous 401 on admin listing routes", nonStaff.status === 403 && bList.status === 403 && anonStaff.status === 401, `${nonStaff.status}/${bList.status}/${anonStaff.status}`);
  const q = await ADMIN.c.get("/api/admin/listings");
  const item = q.json?.data?.find((l) => l.id === rehomed.id);
  check("LIF-03", "admin queue shows photos, phone, owner and pet details", !!item && item.pet.photos.length === 1 && item.contactPhone === "+94719062507" && item.owner.email === A.email, q.status + "");
  const ok = await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "approve" });
  check("LIF-04", "approve publishes it", ok.status === 200 && (await isPublic(T)));

  // privacy of the public payloads
  const pub = (await new Client().get("/api/adoption")).text, feed = (await new Client().get("/api/feed?interests=adopt")).text, home = (await new Client().get("/")).text;
  const forbidden = [A.email, OWNER_NAME, "719062507", secret.medical, secret.chip, "contactPhone", "ownerId"];
  const found = forbidden.filter((f) => pub.includes(f) || feed.includes(f) || home.includes(f));
  check("LIF-05", "public JSON and landing HTML contain no owner email/name, phone, medical notes, microchip", found.length === 0, found.join(","));
  const parsed = JSON.parse(pub).data.find((l) => l.title === T);
  check("LIF-06", "public listing has the expected fields only", !!parsed && Array.isArray(parsed.pet.photos) && parsed.pet.photos.length === 1 && !("owner" in parsed) && !("ownerId" in parsed), JSON.stringify(Object.keys(parsed ?? {})));

  const pause = await A.c.patch(`/api/adoption/${rehomed.id}`, { action: "pause" });
  check("LIF-07", "pause hides it", pause.status === 200 && !(await isPublic(T)));
  const resume = await A.c.patch(`/api/adoption/${rehomed.id}`, { action: "resume" });
  check("LIF-08", "resume shows it again", resume.status === 200 && (await isPublic(T)));
  const badPause = await A.c.patch(`/api/adoption/${rehomed.id}`, { action: "resume" });
  check("LIF-09", "resuming a live listing -> 409", badPause.status === 409, String(badPause.status));

  const bEdit = await B.c.patch(`/api/adoption/${rehomed.id}`, { action: "pause" }), bDel = await B.c.del(`/api/adoption/${rehomed.id}`), bPhoto = await B.c.req("POST", `/api/adoption/${rehomed.id}/photo`, filesForm("file", [goodJpg()]));
  check("LIF-10", "another user cannot pause, withdraw or add photos to my listing (404)", bEdit.status === 404 && bDel.status === 404 && bPhoto.status === 404, `${bEdit.status}/${bDel.status}/${bPhoto.status}`);

  // edit: validation + back to review
  const mine = (await A.c.get("/api/adoption/mine")).json.data.find((l) => l.id === rehomed.id);
  const editBody = { name: "Bruno", species: "DOG", sex: "MALE", breed: "Labrador", weightKg: 13, birthYear: 2024, birthMonth: 3, birthDay: null, title: "Bruno (updated) wants a family", story: mine.story, adoptionDetails: null, city: "Kandy", contactPhone: "0719062507", neutered: "YES", vaccinated: "YES" };
  const badEdit = await A.c.patch(`/api/adoption/${rehomed.id}`, { ...editBody, city: "Kandy 3", contactPhone: "123" });
  check("LIF-11", "listing edit validates (fields.city + fields.contactPhone)", badEdit.status === 400 && !!badEdit.json?.fields?.city && !!badEdit.json?.fields?.contactPhone, JSON.stringify(badEdit.json?.fields));
  const goodEdit = await A.c.patch(`/api/adoption/${rehomed.id}`, editBody);
  check("LIF-12", "valid edit saves and sends it back to review (hidden until approved)", goodEdit.status === 200 && goodEdit.json.data.status === "PENDING_REVIEW" && !(await isPublic("Bruno (updated)")), `${goodEdit.status}`);
  await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "approve" });
  check("LIF-13", "after re-approval the edited listing is public", await isPublic("Bruno (updated)"));

  // photos on a listing
  const add = await A.c.req("POST", `/api/adoption/${rehomed.id}/photo`, filesForm("file", [file(png, "p.png", "image/png")]));
  const st1 = (await db.query(`SELECT status FROM "AdoptionListing" WHERE id=$1`, [rehomed.id])).rows[0].status;
  check("LIF-14", "adding a photo works and puts a live listing back in review", add.status === 201 && add.json.data.photos.length === 2 && st1 === "PENDING_REVIEW", `${add.status} ${st1}`);
  const rem = await A.c.del(`/api/adoption/${rehomed.id}/photo`, { url: add.json.data.photos[1] });
  const last = await A.c.del(`/api/adoption/${rehomed.id}/photo`, { url: rem.json?.data?.photos?.[0] });
  check("LIF-15", "a photo can be removed but the last one cannot (409)", rem.status === 200 && rem.json.data.photos.length === 1 && last.status === 409, `${rem.status}/${last.status}`);
  await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "approve" });

  // unpublish
  const noReason = await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "unpublish" });
  const shortReason = await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "unpublish", reason: "no" });
  check("LIF-16", "unpublish needs a reason of at least 5 characters (400, fields.reason)", noReason.status === 400 && shortReason.status === 400 && !!noReason.json?.fields?.reason, `${noReason.status}/${shortReason.status}`);
  const live = await ADMIN.c.get("/api/admin/listings?status=PUBLISHED");
  check("LIF-17", "admin 'Live listings' list shows it", live.status === 200 && live.json.data.some((l) => l.id === rehomed.id));
  const unpub = await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "unpublish", reason: "Photos do not show the animal clearly." });
  check("LIF-18", "unpublish with a reason hides it", unpub.status === 200 && !(await isPublic("Bruno (updated)")));
  const notif = (await db.query(`SELECT body FROM "Notification" WHERE "userId"=$1 AND type='adoption.unpublished'`, [A.id])).rows[0];
  const mine2 = (await A.c.get("/api/adoption/mine")).json.data.find((l) => l.id === rehomed.id);
  check("LIF-19", "owner is notified with the reason and sees it in My listings", !!notif && notif.body.includes("Photos do not show") && mine2?.status === "REMOVED" && mine2.rejectionReason.includes("Photos do not show"));
  const resub = await A.c.patch(`/api/adoption/${rehomed.id}`, editBody);
  check("LIF-20", "owner can edit and resubmit an unpublished listing (PENDING_REVIEW)", resub.status === 200 && resub.json.data.status === "PENDING_REVIEW");

  // reject
  const rejNo = await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "reject" });
  const rej = await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "reject", reason: "Please add a clearer photo." });
  const mine3 = (await A.c.get("/api/adoption/mine")).json.data.find((l) => l.id === rehomed.id);
  const notif2 = (await db.query(`SELECT body FROM "Notification" WHERE "userId"=$1 AND type='adoption.rejected'`, [A.id])).rows[0];
  check("LIF-21", "reject needs a reason; the owner sees the reason and gets a notification", rejNo.status === 400 && rej.status === 200 && mine3?.rejectionReason === "Please add a clearer photo." && !!notif2);
  const rePending = await A.c.patch(`/api/adoption/${rehomed.id}`, editBody);
  check("LIF-22", "a rejected listing can be fixed and resubmitted", rePending.status === 200 && rePending.json.data.status === "PENDING_REVIEW");
  await ADMIN.c.post(`/api/admin/listings/${rehomed.id}`, { decision: "approve" });

  // withdraw
  const wd = await A.c.del(`/api/adoption/${rehomed.id}`);
  const mine4 = (await A.c.get("/api/adoption/mine")).json.data.find((l) => l.id === rehomed.id);
  check("LIF-23", "owner can withdraw: hidden from the public and from My listings", wd.status === 200 && !(await isPublic("Bruno (updated)")) && !mine4);
}

// ================================================================ adoption completion
{
  await resetLimits();
  const r = await rehome(A.c, RE_DATA({ name: "Coco", title: "Coco is ready for adoption" }));
  const id = r.json.data.id;
  await ADMIN.c.post(`/api/admin/listings/${id}`, { decision: "approve" });
  const ownInq = await A.c.post(`/api/adoption/${id}/inquiries`, { message: "I am asking about my own listing, this should not work." });
  check("ADO-01", "owner cannot inquire about their own listing (400)", ownInq.status === 400, String(ownInq.status));
  const inq = await B.c.post(`/api/adoption/${id}/inquiries`, { message: "Hello! We have a big garden and lots of love to give Coco." });
  check("ADO-02", "an adopter can send an inquiry (201)", inq.status === 201, String(inq.status));
  const done = await A.c.post(`/api/adoption/${id}/complete`, { inquiryId: inq.json.data.id });
  const pet = (await db.query(`SELECT p."ownerId", p."profileKind" FROM "AdoptionListing" l JOIN "Pet" p ON p.id=l."petId" WHERE l.id=$1`, [id])).rows[0];
  const bPets = await B.c.get("/api/pets");
  check("ADO-03", "complete moves the pet to the adopter as a normal private profile (OWNED)", done.status === 200 && pet.ownerId === B.id && pet.profileKind === "OWNED" && bPets.json.data.some((p) => p.name === "Coco"), `${done.status} ${JSON.stringify(pet)}`);
  check("ADO-04", "an adopted pet is no longer in Adoption", !(await isPublic("Coco is ready for adoption")));
}

// ================================================================ legacy: an old OWNED-pet listing
{
  const priv = (await A.c.post("/api/pets", { name: "LegacyPet", species: "DOG" })).json.data;
  await db.query(`INSERT INTO "AdoptionListing" (id, "petId", "ownerId", status, title, story, city, "countryCode", "updatedAt") VALUES ('legacy-${run}', $1, $2, 'REMOVED', 'Old ad', 'An old listing built from a private pet profile before the split happened.', 'Colombo', 'LK', now())`, [priv.id, A.id]);
  await db.query(`UPDATE "AdoptionListing" SET "rejectionReason"='This listing was created before Dodoo separated private pet profiles from adoption listings. Please submit it again with the Rehome a pet form.' WHERE id=$1`, [`legacy-${run}`]);
  const e = await A.c.patch(`/api/adoption/legacy-${run}`, { name: "LegacyPet", species: "DOG", sex: "MALE", breed: null, weightKg: null, birthYear: 2023, birthMonth: 1, birthDay: null, title: "Legacy listing again", story: "x".repeat(40), adoptionDetails: null, city: "Colombo", contactPhone: "0719062507", neutered: "YES", vaccinated: "YES" });
  check("LEG-01", "an old listing made from a private profile cannot be edited back to life (409)", e.status === 409, String(e.status));
}

// ---------------------------------------------------------------- summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log("FAILED:"); for (const f of failed) console.log(`  ${f.id} ${f.name}`); }
await db.end();
process.exit(failed.length ? 1 : 0);
