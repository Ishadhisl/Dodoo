// QA for payment-to-delivery integrity: checkout, PayHere notification, stock, expiry, admin order flow, delivery rule.
// Needs: a running Dodoo server (BASE) started WITH made-up PayHere settings (see QA_MERCHANT_ID / QA_SECRET below, never the real ones),
// Mailpit, and a THROW-AWAY database (DATABASE_URL).
//
//   BASE=http://localhost:3100 DATABASE_URL=postgresql://…/dodoo_qa QA_MERCHANT_ID=1200001 QA_SECRET=… QA_CRON_SECRET=… node qa/payments.mjs
import pg from "pg";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const BASE = process.env.BASE ?? "http://localhost:3100";
const MAILPIT = process.env.MAILPIT ?? "http://localhost:8025";
const MERCHANT = process.env.QA_MERCHANT_ID ?? "1200001";
const SECRET = process.env.QA_SECRET ?? "qa-made-up-merchant-secret";
const CRON = process.env.QA_CRON_SECRET ?? "qa-cron-secret";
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
const newIp = () => `10.99.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resetLimits = () => db.query(`DELETE FROM "RateLimit" WHERE key LIKE 'app:%'`);
const md5 = (x) => createHash("md5").update(x).digest("hex").toUpperCase();

class Client {
  constructor(ip = newIp()) { this.ip = ip; this.cookies = new Map(); }
  async req(method, p, body, headers = {}) {
    const res = await fetch(BASE + p, {
      method, redirect: "manual",
      headers: { Origin: BASE, "x-forwarded-for": this.ip, ...(body !== undefined && !(body instanceof URLSearchParams) ? { "Content-Type": "application/json" } : {}), ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...headers },
      body: body === undefined ? undefined : body instanceof URLSearchParams ? body : JSON.stringify(body)
    });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) this.cookies.set(k, v); else this.cookies.delete(k); }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, json, text, headers: res.headers };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b, h) { return this.req("POST", p, b ?? {}, h); }
  patch(p, b) { return this.req("PATCH", p, b); }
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
async function mailWithSubject(to, part) {
  for (let i = 0; i < 25; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()).messages ?? [];
    const hit = list.find((m) => (m.Subject || "").includes(part));
    if (hit) return await (await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)).json();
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
  return { c, email, id: (await db.query(`SELECT id FROM "User" WHERE email=$1`, [email])).rows[0].id, name };
}

// ---------------------------------------------------------------- helpers
let pcount = 0;
async function mkProduct(stock, priceMinor = 250000) {
  const id = `qa-prod-${run}-${pcount++}`;
  await db.query(`INSERT INTO "Product" (id, slug, name, description, category, currency, "priceMinor", "stockQuantity", "isPublished", "updatedAt") VALUES ($1,$2,$3,'QA product','Food','LKR',$4,$5,true,now())`, [id, id, `QA Product ${pcount}`, priceMinor, stock]);
  return id;
}
const stockOf = async (pid) => (await db.query(`SELECT "stockQuantity" AS s FROM "Product" WHERE id=$1`, [pid])).rows[0].s;
const orderRow = async (id) => (await db.query(`SELECT * FROM "Order" WHERE id=$1`, [id])).rows[0];
const SHIP = { firstName: "Test", lastName: "Buyer", phone: "0771234567", address: "12 Galle Road", district: "Colombo", city: "Colombo 3" };
// The shop allows 3 open unpaid orders per customer. Tests that create many orders for one user close the old ones first (QA database only);
// the test of the limit itself passes { keep: true }.
async function checkout(u, items, ship = {}, { keep = false } = {}) {
  if (!keep) {
    const open = (await db.query(`SELECT count(*)::int AS n FROM "Order" WHERE "userId"=$1 AND status='PENDING'`, [u.id])).rows[0].n;
    if (open >= 3) await db.query(`UPDATE "Order" SET status='CANCELLED', "expiresAt"=NULL WHERE "userId"=$1 AND status='PENDING'`, [u.id]);
  }
  return u.c.post("/api/orders", { items, shipping: { ...SHIP, ...ship } });
}
const sig = (orderId, amount, currency, status, merchant = MERCHANT, secret = SECRET) => md5(merchant + orderId + amount + currency + status + md5(secret));
async function notify(orderId, { status = "2", amount, currency = "LKR", merchant = MERCHANT, secret = SECRET, badSig = false } = {}) {
  const o = await orderRow(orderId);
  const amt = amount ?? (o ? (o.totalMinor / 100).toFixed(2) : "1.00");
  const body = new URLSearchParams({ merchant_id: merchant, order_id: orderId, payment_id: `qa-pay-${orderId.slice(-8)}`, payhere_amount: amt, payhere_currency: currency, status_code: status, md5sig: badSig ? "0".repeat(32) : sig(orderId, amt, currency, status, merchant, secret) });
  const res = await fetch(BASE + "/api/payments/payhere/notify", { method: "POST", body });
  return { status: res.status, text: await res.text() };
}
const sim = (orderId, args = []) => {
  const r = spawnSync("node", ["scripts/simulate-payhere-notify.mjs", orderId, ...args], { env: { ...process.env, PAYHERE_MERCHANT_ID: MERCHANT, PAYHERE_MERCHANT_SECRET: SECRET, BASE_URL: BASE }, encoding: "utf8" });
  return { code: r.status, out: (r.stdout || "").trim() + (r.stderr || "").trim() };
};
const cronRun = (token = CRON) => fetch(BASE + "/api/cron/orders", { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

// ---------------------------------------------------------------- users
const BUYER = await verifiedUser("Buyer Bea");
const OTHER = await verifiedUser("Other Olu");
const ADMIN = await verifiedUser("Staff Sam", "ADMIN");

// ================================================================ checkout
{
  const p = await mkProduct(10);
  const anon = await new Client().post("/api/orders", { items: [{ productId: p, quantity: 1 }], shipping: SHIP });
  check("CHK-01", "signed-out checkout -> 401", anon.status === 401, String(anon.status));
  const badPhone = await checkout(BUYER, [{ productId: p, quantity: 1 }], { phone: "0112345678" });
  check("CHK-02", "bad phone -> 400 with a clear message", badPhone.status === 400 && /mobile/i.test(badPhone.json?.error ?? ""), `${badPhone.status} ${badPhone.json?.error}`);
  await db.query(`UPDATE "DeliveryRate" SET active=false WHERE district='Jaffna'`);
  const inactive = await checkout(BUYER, [{ productId: p, quantity: 1 }], { district: "Jaffna" });
  const unknown = await checkout(BUYER, [{ productId: p, quantity: 1 }], { district: "Atlantis" });
  check("CHK-03", "inactive or unknown district -> 400", inactive.status === 400 && unknown.status === 400, `${inactive.status}/${unknown.status}`);
  for (const q of [0, 21, -1, 1.5]) {
    const r = await checkout(BUYER, [{ productId: p, quantity: q }]);
    check("CHK-04", `quantity ${q} -> 400`, r.status === 400, String(r.status));
  }
  await db.query(`UPDATE "DeliveryRate" SET "feeMinor"=NULL WHERE district='Colombo'`);
  await db.query(`UPDATE "DeliveryRate" SET "feeMinor"=77700 WHERE district='Kandy'`);
  const a = await checkout(BUYER, [{ productId: p, quantity: 1 }], { district: "Colombo" });
  const b = await checkout(BUYER, [{ productId: p, quantity: 1 }], { district: "Kandy" });
  check("CHK-05", "delivery is FREE: a district fee in the database and SHIPPING_FEE_MINOR are both ignored (shipping 0, total = items)", a.status === 201 && b.status === 201 && a.json.data.shippingMinor === 0 && b.json.data.shippingMinor === 0 && a.json.data.totalMinor === 250000 && b.json.data.totalMinor === 250000, `${a.json?.data?.shippingMinor}/${b.json?.data?.shippingMinor}`);
  // tampering: prices, totals and fees sent by the browser are ignored
  await resetLimits();
  const t = await BUYER.c.post("/api/orders", { items: [{ productId: p, quantity: 2, priceMinor: 1, unitPriceMinor: 1 }], totalMinor: 1, shippingMinor: 0, subtotalMinor: 1, shipping: { ...SHIP, feeMinor: 0 } });
  const trow = t.json?.data ? await orderRow(t.json.data.orderId) : null;
  check("CHK-06", "tampered price/total/shipping fields are ignored (server prices)", t.status === 201 && trow?.subtotalMinor === 500000 && trow?.shippingMinor === 0 && trow?.totalMinor === 500000, `${t.status} ${trow?.totalMinor}`);
  const fields = t.json?.data?.checkout?.fields;
  check("CHK-07", "PayHere form: signed hash, server amount, return/notify urls", !!fields && fields.amount === "5000.00" && fields.hash === md5(MERCHANT + fields.order_id + fields.amount + "LKR" + md5(SECRET)) && /\/api\/payments\/payhere\/notify$/.test(fields.notify_url));
}

// last unit cannot be bought twice
{
  await resetLimits();
  const p = await mkProduct(1);
  const [r1, r2] = await Promise.all([checkout(BUYER, [{ productId: p, quantity: 1 }]), checkout(OTHER, [{ productId: p, quantity: 1 }])]);
  const codes = [r1.status, r2.status].sort();
  check("CHK-08", "two parallel checkouts for the last unit: both orders can be created (nothing is reserved) and stock is untouched", codes[0] === 201 && codes[1] === 201 && (await stockOf(p)) === 1, codes.join("/"));
}

// ================================================================ notification (PayHere server-to-server)
await resetLimits();
{
  const p = await mkProduct(5);
  const o = await checkout(BUYER, [{ productId: p, quantity: 2 }]);
  const id = o.json.data.orderId;
  check("NTF-00", "checkout does NOT reserve stock (5 stays 5), stockReserved is false, an expiry is set", (await stockOf(p)) === 5 && (await orderRow(id)).stockReserved === false && !!(await orderRow(id)).expiresAt);
  const r = (x) => `${x.status}`;
  const wrongSig = await notify(id, { badSig: true }), wrongMerchant = await notify(id, { merchant: "9999999" }), wrongAmt = await notify(id, { amount: "1.00" }), wrongCur = await notify(id, { currency: "USD" });
  const unknownOrder = await notify("does-not-exist");
  const wrongSecret = await notify(id, { secret: "not-the-secret" });
  check("NTF-01", "forged notifications are rejected: bad signature, wrong secret, wrong merchant, wrong amount, wrong currency (400)", [wrongSig, wrongMerchant, wrongAmt, wrongCur, wrongSecret].every((x) => x.status === 400), [wrongSig, wrongMerchant, wrongAmt, wrongCur, wrongSecret].map(r).join("/"));
  check("NTF-02", "unknown order id with a valid signature -> 404", unknownOrder.status === 404, String(unknownOrder.status));
  check("NTF-03", "nothing changed after all the forged notifications", (await orderRow(id)).status === "PENDING");
  const zero = await notify(id, { status: "0" });
  check("NTF-04", "status 0 (pending at PayHere) changes nothing", zero.status === 200 && (await orderRow(id)).status === "PENDING");
  // the return URL alone never changes anything
  await BUYER.c.get(`/?order=${id}`); await BUYER.c.get(`/?order=${id}&status_code=2`); await BUYER.c.get(`/api/orders/${id}?status=PAID`);
  check("NTF-05", "the return URL (even with status_code=2) never marks an order paid", (await orderRow(id)).status === "PENDING");
  const ok = await notify(id, { status: "2" });
  const row = await orderRow(id);
  check("NTF-06", "a correctly signed status 2 makes it PAID exactly once", ok.status === 200 && row.status === "PAID" && row.providerReference === `qa-pay-${id.slice(-8)}`, `${ok.status} ${row.status}`);
  check("NTF-07", "stock stays decremented once (3), not twice", (await stockOf(p)) === 3, String(await stockOf(p)));
  const again = await notify(id, { status: "2" });
  const audits = (await db.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE action='order.paid' AND "resourceId"=$1`, [id])).rows[0].n;
  check("NTF-08", "a repeated notification changes nothing (one audit row, stock unchanged)", again.status === 200 && audits === 1 && (await stockOf(p)) === 3, `audits=${audits}`);
  const mail = await mailWithSubject(BUYER.email, id.slice(-8).toUpperCase());
  check("NTF-09", "one confirmation email with the order number, items and address", !!mail && /Galle Road/.test(mail.HTML ?? "") && /QA Product/.test(mail.HTML ?? ""), mail?.Subject);
  const cancelAfterPaid = await notify(id, { status: "-2" });
  check("NTF-10", "a failed/cancel notification cannot undo a PAID order", cancelAfterPaid.status === 200 && (await orderRow(id)).status === "PAID");
  const refund = await notify(id, { status: "-3" });
  check("NTF-11", "status -3 refunds a PAID order", refund.status === 200 && (await orderRow(id)).status === "REFUNDED");

  // failed payment returns the stock
  const p2 = await mkProduct(4);
  const o2 = await checkout(BUYER, [{ productId: p2, quantity: 3 }]);
  const id2 = o2.json.data.orderId;
  const failed = await notify(id2, { status: "-2" });
  check("NTF-12", "status -2 cancels a PENDING order; stock was never touched (still 4)", failed.status === 200 && (await orderRow(id2)).status === "CANCELLED" && (await stockOf(p2)) === 4, `stock ${await stockOf(p2)}`);
  const refundUnpaid = await notify(id2, { status: "-3" });
  check("NTF-13", "status -3 does not refund an order that was never paid", refundUnpaid.status === 200 && (await orderRow(id2)).status === "CANCELLED");
}

// ================================================================ expiry (cron) and late payment
await resetLimits();
{
  const p = await mkProduct(3);
  const o = await checkout(BUYER, [{ productId: p, quantity: 2 }]);
  const id = o.json.data.orderId;
  await db.query(`UPDATE "Order" SET "expiresAt"=now()-interval '5 minutes' WHERE id=$1`, [id]);
  const wrong = await cronRun("wrong-secret"), none = await fetch(BASE + "/api/cron/orders");
  check("EXP-01", "cron refuses a wrong or missing bearer secret (401)", wrong.status === 401 && none.status === 401, `${wrong.status}/${none.status}`);
  const done = await cronRun();
  check("EXP-02", "cron cancels the expired unpaid order; stock was never touched (still 3)", done.status === 200 && (await orderRow(id)).status === "CANCELLED" && (await stockOf(p)) === 3, `${done.status} stock ${await stockOf(p)}`);
  const late = await notify(id, { status: "2" });
  const row = await orderRow(id);
  check("EXP-03", "a late payment on an expiry-cancelled order still gives PAID (the customer paid)", late.status === 200 && row.status === "PAID", `${late.status} ${row.status}`);
  check("EXP-04", "its stock is taken again (3 -> 1)", (await stockOf(p)) === 1, String(await stockOf(p)));
}

// ================================================================ delivery rule (nothing unpaid is ever shipped)
await resetLimits();
{
  const p = await mkProduct(30);
  const mk = async (u = BUYER) => (await checkout(u, [{ productId: p, quantity: 1 }])).json.data.orderId;
  const pending = await mk();
  const cust = await BUYER.c.patch(`/api/admin/orders/${pending}`, { status: "PROCESSING" });
  const custList = await BUYER.c.get("/api/admin/orders");
  const anonAdmin = await new Client().get("/api/admin/orders");
  check("DEL-01", "a customer gets 403 and a signed-out visitor 401 on admin order routes", cust.status === 403 && custList.status === 403 && anonAdmin.status === 401, `${cust.status}/${custList.status}/${anonAdmin.status}`);
  const other = await OTHER.c.get(`/api/orders/${pending}`);
  check("DEL-02", "another customer cannot read my order (404)", other.status === 404, String(other.status));

  // every move from PENDING except cancel is refused; and no sequence of calls reaches PROCESSING/SHIPPED/DELIVERED
  const tryAll = [];
  for (let round = 0; round < 3; round++) for (const status of ["PROCESSING", "SHIPPED", "DELIVERED", "REFUNDED", "CANCELLED"]) tryAll.push((await ADMIN.c.patch(`/api/admin/orders/${pending}`, { status, carrier: "DHL", trackingNumber: "TRK123456" })).status);
  const finalStatus = (await orderRow(pending)).status;
  check("DEL-03", "an unpaid order can never become processing, shipped, delivered or refunded by any sequence of staff calls", ["PENDING", "CANCELLED"].includes(finalStatus) && !(await db.query(`SELECT 1 FROM "AuditLog" WHERE "resourceId"=$1 AND action IN ('order.processing','order.shipped','order.delivered')`, [pending])).rowCount, `final ${finalStatus}; codes ${tryAll.join(",")}`);

  // a PAID order moves in order only
  const o = await mk();
  await notify(o, { status: "2" });
  const shipEarly = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "SHIPPED", carrier: "DHL", trackingNumber: "TRK123456" });
  const delEarly = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "DELIVERED" });
  check("DEL-04", "PAID cannot jump to SHIPPED or DELIVERED (409)", shipEarly.status === 409 && delEarly.status === 409 && (await orderRow(o)).status === "PAID", `${shipEarly.status}/${delEarly.status}`);
  const proc = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "PROCESSING" });
  const noTrack = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "SHIPPED" });
  const noTrack2 = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "SHIPPED", carrier: "DHL" });
  check("DEL-05", "SHIPPED needs courier AND tracking number (400)", proc.status === 200 && noTrack.status === 400 && noTrack2.status === 400, `${proc.status}/${noTrack.status}/${noTrack2.status}`);
  const delBeforeShip = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "DELIVERED" });
  check("DEL-06", "DELIVERED before SHIPPED -> 409", delBeforeShip.status === 409);
  const ship = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "SHIPPED", carrier: "Pronto", trackingNumber: "PR123456" });
  check("DEL-07", "SHIPPED with courier and tracking works", ship.status === 200);
  const shipMail = await mailWithSubject(BUYER.email, "on its way");
  check("DEL-08", "the customer gets a shipping email with courier and tracking", !!shipMail && /PR123456/.test(shipMail.HTML ?? ""));
  const mine = await BUYER.c.get("/api/orders");
  const mineOrder = mine.json?.data?.find((x) => x.id === o);
  check("DEL-09", "the customer sees status, courier and tracking in My orders", mineOrder?.status === "SHIPPED" && mineOrder.carrier === "Pronto" && mineOrder.trackingNumber === "PR123456");
  const cancelShipped = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "CANCELLED" });
  check("DEL-10", "a shipped order can no longer be cancelled (409)", cancelShipped.status === 409);
  const deliver = await ADMIN.c.patch(`/api/admin/orders/${o}`, { status: "DELIVERED" });
  check("DEL-11", "SHIPPED -> DELIVERED works", deliver.status === 200 && (await orderRow(o)).status === "DELIVERED");

  // cancelling a PAID order puts the goods back
  const before = await stockOf(p);
  const o2 = await mk(); await notify(o2, { status: "2" });
  const mid = await stockOf(p);
  const cancel = await ADMIN.c.patch(`/api/admin/orders/${o2}`, { status: "CANCELLED" });
  check("DEL-12", "cancelling a PAID order returns its stock", cancel.status === 200 && mid === before - 1 && (await stockOf(p)) === before, `${before} -> ${mid} -> ${await stockOf(p)}`);

  // a never-paid cancelled order cannot be 'refunded'
  const o3 = await mk();
  await ADMIN.c.patch(`/api/admin/orders/${o3}`, { status: "CANCELLED" });
  const refundNever = await ADMIN.c.patch(`/api/admin/orders/${o3}`, { status: "REFUNDED" });
  check("DEL-13", "a never-paid cancelled order cannot be marked refunded (409)", refundNever.status === 409, String(refundNever.status));
}

// ================================================================ stock leaves the shelf only AFTER payment
await resetLimits();
await db.query(`UPDATE "DeliveryRate" SET active=true`);
{
  // creating orders never touches stock; asking for too much gives a clear 409
  const p = await mkProduct(4);
  const o = await checkout(BUYER, [{ productId: p, quantity: 3 }]);
  check("STK-01", "creating an order does not change stock (4 stays 4) and reserves nothing", o.status === 201 && (await stockOf(p)) === 4 && (await orderRow(o.json.data.orderId)).stockReserved === false);
  const over = await checkout(BUYER, [{ productId: p, quantity: 5 }]);
  check("STK-02", "asking for more than is left -> 409 naming the item and how many are left", over.status === 409 && /Only 4 left of QA Product/.test(over.json?.error ?? ""), over.json?.error);
  const zero = await mkProduct(0);
  const none = await checkout(BUYER, [{ productId: zero, quantity: 1 }]);
  check("STK-03", "an out-of-stock item cannot be ordered (409 'out of stock')", none.status === 409 && /out of stock/i.test(none.json?.error ?? ""), none.json?.error);

  await resetLimits();
  const U = await verifiedUser("Many Orders Mo"); const pp = await mkProduct(50); const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await checkout(U, [{ productId: pp, quantity: 1 }], {}, { keep: true })).status);
  check("STK-04", "no cap on unpaid orders: 6 in a row all succeed and stock is still 50", codes.every((c) => c === 201) && (await stockOf(pp)) === 50, codes.join(","));

  // lazy expiry (no cron): tidies the unpaid order, touches no stock
  await resetLimits();
  const lp = await mkProduct(4);
  const lo = (await checkout(BUYER, [{ productId: lp, quantity: 3 }])).json.data.orderId;
  await db.query(`UPDATE "Order" SET "expiresAt"=now()-interval '3 minutes' WHERE id=$1`, [lo]);
  await sleep(61_000);   // the lazy expiry runs at most once a minute per server process
  await new Client().get("/api/products"); await sleep(500);
  check("STK-05", "an expired unpaid order is cancelled by the lazy expiry without calling cron, and stock is untouched (4)", (await orderRow(lo)).status === "CANCELLED" && (await stockOf(lp)) === 4);
}

// two customers, one unit: both may order and pay; the first payer is clean, the second is told
await resetLimits();
{
  const sp = await mkProduct(1);
  const oa = (await checkout(BUYER, [{ productId: sp, quantity: 1 }])).json.data.orderId;
  const ob = (await checkout(OTHER, [{ productId: sp, quantity: 1 }])).json.data.orderId;
  await notify(oa);
  const ra = await orderRow(oa);
  check("STK-10", "first payer: PAID, stock 1 -> 0, paidAt set, no attention note", ra.status === "PAID" && !!ra.paidAt && ra.attentionNote === null && (await stockOf(sp)) === 0, `stock ${await stockOf(sp)}`);
  await notify(ob);
  const rb = await orderRow(ob);
  check("STK-11", "second payer: still PAID (they paid) with 'Paid but out of stock' note, an audit row, stock stays 0 (never negative)", rb.status === "PAID" && /Paid but out of stock: QA Product/.test(rb.attentionNote ?? "") && (await db.query(`SELECT 1 FROM "AuditLog" WHERE action='order.paid_stock_short' AND "resourceId"=$1`, [ob])).rowCount === 1 && (await stockOf(sp)) === 0, rb.attentionNote);
  const mail = await mailWithSubject(OTHER.email, "About your Dodoo order");
  const note = (await db.query(`SELECT 1 FROM "Notification" WHERE "userId"=$1 AND type='order.paid_stock_short'`, [OTHER.id])).rowCount;
  check("STK-12", "the second customer gets an email and a notification that explain what happens next", !!mail && /refund/i.test(mail.HTML ?? "") && note === 1);
  const again = await notify(ob);
  check("STK-13", "replaying the notification changes nothing (stock 0, one audit row)", again.status === 200 && (await stockOf(sp)) === 0 && (await db.query(`SELECT 1 FROM "AuditLog" WHERE action='order.paid_stock_short' AND "resourceId"=$1`, [ob])).rowCount === 1);
  const list = await ADMIN.c.get("/api/admin/orders?status=PAID");
  const inList = list.json?.data?.find((x) => x.id === ob);
  check("STK-14", "the admin order list carries the attention note and the customer phone", /out of stock/i.test(inList?.attentionNote ?? "") && inList?.shippingAddress?.phone === "+94771234567");
  const proc = await ADMIN.c.patch(`/api/admin/orders/${ob}`, { status: "PROCESSING" });
  check("STK-15", "moving the order on clears the note", proc.status === 200 && (await orderRow(ob)).attentionNote === null);
  const cancelShort = await ADMIN.c.patch(`/api/admin/orders/${ob}`, { status: "CANCELLED" });
  check("STK-16", "cancelling the short order gives back nothing (those units were never taken): stock stays 0", cancelShort.status === 200 && (await stockOf(sp)) === 0, `stock ${await stockOf(sp)}`);
  const cancelClean = await ADMIN.c.patch(`/api/admin/orders/${oa}`, { status: "CANCELLED" });
  check("STK-17", "cancelling the first (paid, stock taken) order gives its unit back exactly once", cancelClean.status === 200 && (await stockOf(sp)) === 1, `stock ${await stockOf(sp)}`);
}

// legacy orders: made before this change, stock already taken at checkout (stockReserved = true)
await resetLimits();
{
  const lp = await mkProduct(10);
  let n = 0;
  const legacy = async (qty) => {
    const id = `qa-legacy-${run}-${n++}`;
    await db.query(`UPDATE "Product" SET "stockQuantity"="stockQuantity"-$2 WHERE id=$1`, [lp, qty]);          // what the old checkout did
    await db.query(`INSERT INTO "Order" (id,"userId",status,currency,"subtotalMinor","shippingMinor","totalMinor","paymentProvider","shippingAddress","stockReserved","expiresAt","updatedAt") VALUES ($1,$2,'PENDING','LKR',$3,0,$3,'payhere',$4::jsonb,true,now()+interval '20 minutes',now())`, [id, BUYER.id, 250000 * qty, JSON.stringify(SHIP)]);
    await db.query(`INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceMinor","productName") VALUES ($1,$2,$3,$4,250000,'Legacy item')`, [`${id}-i`, id, lp, qty]);
    return id;
  };
  const l1 = await legacy(1);                         // stock 10 -> 9
  await notify(l1);
  check("LEG-01", "legacy order paid: stock is NOT taken a second time (stays 9), stockReserved cleared", (await orderRow(l1)).status === "PAID" && (await stockOf(lp)) === 9 && (await orderRow(l1)).stockReserved === false, `stock ${await stockOf(lp)}`);
  const l2 = await legacy(2);                         // stock 9 -> 7
  await notify(l2, { status: "-2" }); await notify(l2, { status: "-2" });
  check("LEG-02", "legacy order cancelled by PayHere: its 2 units come back exactly once (7 -> 9, replay changes nothing)", (await orderRow(l2)).status === "CANCELLED" && (await stockOf(lp)) === 9, `stock ${await stockOf(lp)}`);
  const l3 = await legacy(1);                         // stock 9 -> 8
  await db.query(`UPDATE "Order" SET "expiresAt"=now()-interval '2 minutes' WHERE id=$1`, [l3]);
  await cronRun(); await cronRun();
  check("LEG-03", "legacy order expired: its unit comes back exactly once (8 -> 9)", (await orderRow(l3)).status === "CANCELLED" && (await stockOf(lp)) === 9, `stock ${await stockOf(lp)}`);
}

// free delivery in every district
await resetLimits();
{
  const fp = await mkProduct(500, 100000);
  const districts = (await db.query(`SELECT district FROM "DeliveryRate" WHERE active ORDER BY district`)).rows.map((r) => r.district);
  const bad = [];
  for (const [i, d] of districts.entries()) {
    if (i % 8 === 7) await resetLimits();
    const r = await checkout(BUYER, [{ productId: fp, quantity: 2 }], { district: d });
    if (!(r.status === 201 && r.json.data.shippingMinor === 0 && r.json.data.totalMinor === 200000 && r.json.data.checkout.fields.amount === "2000.00")) bad.push(`${d}:${r.status}`);
  }
  check("FREE-01", `all ${districts.length} districts: shipping 0, total = items, PayHere amount = items`, districts.length === 25 && bad.length === 0, bad.join(","));
  await resetLimits();
  const tamper = await BUYER.c.post("/api/orders", { items: [{ productId: fp, quantity: 1 }], shippingMinor: 99900, shipping: { ...SHIP, feeMinor: 99900 } });
  check("FREE-02", "a shipping fee sent by the browser is ignored", tamper.status === 201 && tamper.json.data.shippingMinor === 0 && tamper.json.data.totalMinor === 100000);
  const pub = await new Client().get("/api/delivery-rates");
  check("FREE-03", "public delivery list: 25 districts, every fee 0", pub.json?.data?.length === 25 && pub.json.data.every((r) => r.feeMinor === 0));
}

// ================================================================ the whole journey
await resetLimits();
{
  const p = await mkProduct(5, 180000);
  const J = await verifiedUser("Journey Jo");
  const co = await checkout(J, [{ productId: p, quantity: 2 }], { district: "Galle", city: "Galle Fort" });
  const id = co.json.data.orderId;
  console.log("      step 1  checkout ->", co.status, "order", id.slice(-8).toUpperCase(), "total", co.json.data.totalMinor, "(PENDING)");
  const s1 = (await orderRow(id)).status;
  // The real simulator script, including its deliberately wrong variants: every one must be refused and change nothing.
  const bad = ["--bad-signature", "--bad-merchant", "--bad-amount", "--bad-currency"].map((flag) => ({ flag, ...sim(id, [flag]) }));
  for (const r of bad) console.log("      step 2 ", r.out);
  check("SIM-01", "simulator --bad-signature / --bad-merchant / --bad-amount / --bad-currency are each refused with HTTP 400", bad.every((r) => r.code === 1 && /HTTP 400/.test(r.out)), bad.map((r) => r.code).join(","));
  check("SIM-02", "the order is still PENDING after the forged notifications", (await orderRow(id)).status === "PENDING");
  const pend = sim(id, ["0"]);
  console.log("      step 3 ", pend.out);
  check("SIM-03", "simulator status 0 (pending) -> 200 and nothing changes", pend.code === 0 && (await orderRow(id)).status === "PENDING");
  const paid = sim(id, ["2"]);
  console.log("      step 4 ", paid.out);
  const s2 = (await orderRow(id)).status;
  const paidAgain = sim(id, ["2"]);
  console.log("      step 4b", paidAgain.out);
  check("SIM-04", "simulator status 2 -> PAID; repeating it changes nothing (stock taken once)", paid.code === 0 && s2 === "PAID" && paidAgain.code === 0 && (await stockOf(p)) === 3, `stock ${await stockOf(p)}`);
  const conf = await mailWithSubject(J.email, id.slice(-8).toUpperCase());
  const unpaidShip = await ADMIN.c.patch(`/api/admin/orders/${(await checkout(J, [{ productId: p, quantity: 1 }])).json.data.orderId}`, { status: "SHIPPED", carrier: "Domex", trackingNumber: "DX00000000" });
  console.log("      step 5  try to ship a fresh UNPAID order ->", unpaidShip.status, unpaidShip.json?.error);
  check("SIM-05", "staff cannot ship an unpaid order (409)", unpaidShip.status === 409);
  await ADMIN.c.patch(`/api/admin/orders/${id}`, { status: "PROCESSING" });
  const s3 = (await orderRow(id)).status;
  console.log("      step 6  staff: PROCESSING ->", s3);
  await ADMIN.c.patch(`/api/admin/orders/${id}`, { status: "SHIPPED", carrier: "Domex", trackingNumber: "DX99887766" });
  const shipMail = await mailWithSubject(J.email, "on its way");
  const seen = (await J.c.get("/api/orders")).json?.data?.find((x) => x.id === id);
  await ADMIN.c.patch(`/api/admin/orders/${id}`, { status: "DELIVERED" });
  const s5 = (await orderRow(id)).status;
  const countMails = async (part) => { for (let i = 0; i < 20; i++) { const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${J.email}"`)}`)).json()).messages ?? []; const n = list.filter((m) => (m.Subject || "").includes(part)).length; if (n) return n; await sleep(300); } return 0; };
  const deliveredMails = await countMails("was delivered");
  const badMove = await ADMIN.c.patch(`/api/admin/orders/${id}`, { status: "DELIVERED" });   // already delivered: invalid
  await sleep(800);
  const after = await countMails("was delivered");
  check("EML-01", "moving an order to DELIVERED emails the customer exactly once; an invalid move (409) sends nothing more", deliveredMails === 1 && badMove.status === 409 && after === 1, `${deliveredMails}/${badMove.status}/${after}`);
  check("JNY-01", "journey: PENDING -> PAID -> PROCESSING -> SHIPPED -> DELIVERED with both emails and the customer seeing tracking", [s1, s2, s3, seen?.status, s5].join(">") === "PENDING>PAID>PROCESSING>SHIPPED>DELIVERED" && !!conf && !!shipMail && seen?.trackingNumber === "DX99887766", [s1, s2, s3, seen?.status, s5].join(">"));
}

// ---------------------------------------------------------------- summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log("FAILED:"); for (const f of failed) console.log(`  ${f.id} ${f.name}`); }
await db.end();
process.exit(failed.length ? 1 : 0);
