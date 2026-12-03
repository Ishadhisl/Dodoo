// QA for the admin dashboard (/admin) and its APIs: access, income maths around Asia/Colombo midnight, counts, CSV export, filters, delivery.
// Needs a running Dodoo server (BASE), Mailpit and a THROW-AWAY database (DATABASE_URL, name must contain qa or test).
//   BASE=http://localhost:3100 DATABASE_URL=postgresql://…/dodoo_qa node qa/admin-dashboard.mjs
import pg from "pg";

const BASE = process.env.BASE ?? "http://localhost:3100";
const MAILPIT = process.env.MAILPIT ?? "http://localhost:8025";
if (!process.env.DATABASE_URL || !/qa|test/i.test(process.env.DATABASE_URL)) { console.error("Set DATABASE_URL to a throw-away QA/test database (its name must contain 'qa' or 'test')."); process.exit(2); }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

const run = Date.now().toString(36);
const results = [];
const check = (id, name, ok, detail = "") => { results.push({ id, name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? `  (${detail})` : ""}`); };
let ipCounter = 1;
const newIp = () => `10.66.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resetLimits = () => db.query(`DELETE FROM "RateLimit"`);

class Client {
  constructor(ip = newIp()) { this.ip = ip; this.cookies = new Map(); }
  async req(method, p, body, headers = {}) {
    const res = await fetch(BASE + p, {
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
  post(p, b) { return this.req("POST", p, b ?? {}); }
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

// ---- independent date maths (does NOT use the app's code): Sri Lanka calendar days via Intl ----
const dayKey = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(d);       // 2026-12-03
const addDays = (key, n) => { const t = Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) + n * 86_400_000; return new Date(t).toISOString().slice(0, 10); };
const mondayOf = (key) => { const dow = new Date(`${key}T00:00:00Z`).getUTCDay(); return addDays(key, -((dow + 6) % 7)); };   // Monday = start
const at = (key, hhmm) => `${key}T${hhmm}:00+05:30`;
const money = (minor) => new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" }).format(minor / 100);
const squash = (t) => t.replace(/[\s  ]/g, "");

const TODAY = dayKey(new Date());
const YESTERDAY = addDays(TODAY, -1);
const WEEK_START = mondayOf(TODAY), MONTH = TODAY.slice(0, 7);

const CUSTOMER = await verifiedUser("Dash Customer");
const MOD = await verifiedUser("Dash Moderator", "MODERATOR");
const ADMIN = await verifiedUser("Dash Admin", "ADMIN");
const anon = new Client();

// ================================================================ access
{
  const pages = ["/admin", "/admin/orders", "/admin/products", "/admin/adoption", "/admin/messages", "/admin/delivery"];
  const a = [], c = [];
  for (const p of pages) { a.push((await anon.get(p)).status); c.push((await CUSTOMER.c.get(p)).status); }
  check("ACC-01", "signed-out visitor gets 404 on every /admin page", a.every((s) => s === 404), a.join(","));
  check("ACC-02", "a normal customer gets 404 on every /admin page (no hint it exists)", c.every((s) => s === 404), c.join(","));
  const html = (await anon.get("/admin")).text;
  check("ACC-03", "the 404 page shows no dashboard content", !/Income|Overview|Dodoo admin/i.test(html.replace(/<title>.*?<\/title>/i, "")) );
  const adminOk = [];
  for (const p of pages) adminOk.push((await ADMIN.c.get(p)).status);
  check("ACC-04", "an admin gets 200 on every section", adminOk.every((s) => s === 200), adminOk.join(","));
  const modOk = (await MOD.c.get("/admin")).status;
  const modMoney = ["/admin", "/admin/orders", "/admin/products", "/admin/delivery", "/admin/care-centers", "/admin/holidays"], modContent = ["/admin/adoption", "/admin/messages", "/admin/articles"];
  const mm = [], mc = [];
  for (const p of modMoney) { const r = await MOD.c.get(p); mm.push(`${r.status}${/adoption/.test(r.headers.get("location") ?? "") ? "->adoption" : ""}`); }
  for (const p of modContent) mc.push((await MOD.c.get(p)).status);
  check("ACC-05", "a moderator is sent away from the money / store pages (redirect to /admin/adoption) and reaches the content pages (200)", mm.every((x) => /^30[78]->adoption$/.test(x)) && mc.every((x) => x === 200), mm.join(",") + " | " + mc.join(","));
  const modDenied = [["GET", "/api/admin/stats"], ["GET", "/api/admin/orders"], ["GET", "/api/admin/orders/export"], ["GET", "/api/admin/delivery"], ["GET", "/api/admin/products"], ["GET", "/api/admin/providers"], ["GET", "/api/admin/holidays"], ["PATCH", "/api/admin/delivery"]];
  const md = [];
  for (const [m, p] of modDenied) md.push((await MOD.c.req(m, p, m === "PATCH" ? { district: "Colombo", active: true } : undefined)).status);
  check("ACC-09", "a moderator gets 403 on every money / store API (stats, orders, export, delivery, products, providers, holidays)", md.every((x) => x === 403), md.join(","));
  const modOkApi = [];
  for (const p of ["/api/admin/listings", "/api/admin/messages", "/api/admin/articles"]) modOkApi.push((await MOD.c.get(p)).status);
  check("ACC-10", "a moderator can still use the content APIs (listings, messages, articles)", modOkApi.every((x) => x === 200), modOkApi.join(","));
  const adminApi = [];
  for (const p of ["/api/admin/stats", "/api/admin/orders", "/api/admin/providers", "/api/admin/holidays", "/api/admin/listings"]) adminApi.push((await ADMIN.c.get(p)).status);
  check("ACC-11", "an admin keeps full access to those APIs", adminApi.every((x) => x === 200), adminApi.join(","));
  const modHtml = (await MOD.c.get("/admin/adoption")).text, adminHtml = (await ADMIN.c.get("/admin/adoption")).text;
  check("ACC-12", "the moderator's menu has no Orders / Products / Delivery links, the admin's has them", !/href="\/admin\/(orders|products|delivery)"/.test(modHtml) && /href="\/admin\/orders"/.test(adminHtml));
  const apis = [["GET", "/api/admin/stats"], ["GET", "/api/admin/orders"], ["GET", "/api/admin/orders/export"], ["GET", "/api/admin/delivery"], ["GET", "/api/admin/products"], ["GET", "/api/admin/listings"], ["GET", "/api/admin/messages"]];
  const anonCodes = [], custCodes = [];
  for (const [m, p] of apis) { anonCodes.push((await anon.req(m, p)).status); custCodes.push((await CUSTOMER.c.req(m, p)).status); }
  check("ACC-06", "every admin API: 401 signed out", anonCodes.every((s) => s === 401), anonCodes.join(","));
  check("ACC-07", "every admin API: 403 for a normal customer", custCodes.every((s) => s === 403), custCodes.join(","));
  const robots = (await ADMIN.c.get("/admin")).text;
  check("ACC-08", "the admin pages are marked noindex", /noindex/i.test(robots));
}

// ================================================================ income maths
const before = (await ADMIN.c.get("/api/admin/stats")).json.data;
const mkOrder = async (id, status, totalMinor, paidAtIso, extra = {}) => {
  await db.query(`INSERT INTO "Order" (id,"userId",status,currency,"subtotalMinor","shippingMinor","totalMinor","paymentProvider","shippingAddress","stockReserved","paidAt","updatedAt") VALUES ($1,$2,$3,'LKR',$4,0,$4,'payhere',$5::jsonb,false,$6,now())`,
    [id, CUSTOMER.id, status, totalMinor, JSON.stringify({ firstName: "Dash", lastName: "Buyer", phone: "+94771234567", address: "1 Dash Road", city: "Colombo", district: "Colombo", ...extra }), paidAtIso ? new Date(paidAtIso).toISOString() : null]);   // the column has no time zone: store the UTC instant
};
const mkItem = async (orderId, productName, qty, unit) => {
  const pid = `${orderId}-p`;   // OrderItem needs a real product
  await db.query(`INSERT INTO "Product" (id,slug,name,description,category,currency,"priceMinor","stockQuantity","isPublished","updatedAt") VALUES ($1,$1,$2,'ranking test product','Food','LKR',$3,100,false,now())`, [pid, productName, unit]);
  await db.query(`INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceMinor","productName") VALUES ($1,$2,$3,$4,$5,$6)`, [`${orderId}-i`, orderId, pid, qty, unit, productName]);
};
const O = (n) => `qa-dash-${run}-${n}`;
const seeds = [
  { n: "A", status: "PAID", total: 100000, paidAt: at(TODAY, "00:30"), note: "today, just after Sri Lanka midnight (UTC date is still yesterday)" },
  { n: "H", status: "PAID", total: 120000, paidAt: at(TODAY, "23:45"), note: "today, just before the next midnight" },
  { n: "B", status: "PROCESSING", total: 250000, paidAt: at(YESTERDAY, "23:30"), note: "yesterday, just before midnight" },
  { n: "C", status: "SHIPPED", total: 300000, paidAt: at(addDays(TODAY, -3), "12:00"), note: "3 days ago" },
  { n: "D", status: "DELIVERED", total: 50000, paidAt: at(addDays(TODAY, -40), "12:00"), note: "40 days ago (outside the 30-day chart)" },
  { n: "E", status: "REFUNDED", total: 700000, paidAt: at(TODAY, "10:00"), note: "refunded: not income" },
  { n: "F", status: "PENDING", total: 900000, paidAt: null, note: "unpaid" },
  { n: "G", status: "CANCELLED", total: 800000, paidAt: null, note: "cancelled, never paid" }
];
for (const x of seeds) await mkOrder(O(x.n), x.status, x.total, x.paidAt, x.n === "C" ? { district: "=HYPERLINK(\"http://evil.example\")" } : {});
// items for the rankings: X sells many cheap units, Y sells one very expensive unit (both in income orders inside 30 days)
await mkItem(O("A"), `ZZ Rank Units ${run}`, 5000, 100);
await mkItem(O("B"), `ZZ Rank Income ${run}`, 1, 90_000_000);
await mkItem(O("D"), `ZZ Rank Old ${run}`, 99999, 100);        // 40 days ago: must not appear in the 30-day ranking
await mkItem(O("F"), `ZZ Rank Unpaid ${run}`, 99999, 100);     // unpaid: must not appear
await db.query(`UPDATE "Order" SET "paidAt"="paidAt" WHERE false`);

const after = (await ADMIN.c.get("/api/admin/stats")).json.data;
const inRange = (s, from) => seeds.filter((x) => ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(x.status) && x.paidAt && dayKey(new Date(x.paidAt)) >= from && dayKey(new Date(x.paidAt)) <= TODAY).reduce((n, x) => n + x.total, 0);
const expectDelta = {
  today: seeds.filter((x) => ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(x.status) && x.paidAt && dayKey(new Date(x.paidAt)) === TODAY).reduce((n, x) => n + x.total, 0),
  week: inRange(seeds, WEEK_START),
  month: seeds.filter((x) => ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(x.status) && x.paidAt && dayKey(new Date(x.paidAt)).startsWith(MONTH)).reduce((n, x) => n + x.total, 0),
  all: seeds.filter((x) => ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(x.status)).reduce((n, x) => n + x.total, 0)
};
check("INC-01", `income today changes by exactly ${money(expectDelta.today)} (A at 00:30 and H at 23:45 Sri Lanka time count today; B at 23:30 yesterday does not)`, after.income.todayMinor - before.income.todayMinor === expectDelta.today, `${after.income.todayMinor - before.income.todayMinor} vs ${expectDelta.today}`);
check("INC-02", `income this week (Mon to Sun, week starts ${WEEK_START}) changes by exactly ${money(expectDelta.week)}`, after.income.weekMinor - before.income.weekMinor === expectDelta.week, `${after.income.weekMinor - before.income.weekMinor} vs ${expectDelta.week}`);
check("INC-03", `income this month (${MONTH}) changes by exactly ${money(expectDelta.month)}`, after.income.monthMinor - before.income.monthMinor === expectDelta.month, `${after.income.monthMinor - before.income.monthMinor} vs ${expectDelta.month}`);
check("INC-04", `income all time changes by exactly ${money(expectDelta.all)} (refunded, pending and unpaid-cancelled orders add nothing)`, after.income.allTimeMinor - before.income.allTimeMinor === expectDelta.all, `${after.income.allTimeMinor - before.income.allTimeMinor} vs ${expectDelta.all}`);
check("INC-05", "refunded total goes up by the refunded order only (700000) and is NOT part of income", after.refunded.totalMinor - before.refunded.totalMinor === 700000 && after.refunded.orders - before.refunded.orders === 1);
const monthCount = seeds.filter((x) => ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"].includes(x.status) && x.paidAt && dayKey(new Date(x.paidAt)).startsWith(MONTH)).length;
check("INC-06", "paid orders this month and the average order value are consistent", after.month.paidOrders - before.month.paidOrders === monthCount && after.month.averageOrderMinor === Math.round(after.income.monthMinor / after.month.paidOrders));
check("INC-07", "the day boundaries reported by the server are Sri Lanka midnight (00:00+05:30)", new Date(after.boundaries.todayStart).getTime() === Date.parse(at(TODAY, "00:00")) && new Date(after.boundaries.weekStart).getTime() === Date.parse(at(WEEK_START, "00:00")) && new Date(after.boundaries.monthStart).getTime() === Date.parse(at(`${MONTH}-01`, "00:00")), after.boundaries.todayStart);
const chartDelta = (key) => (after.last30Days.find((d) => d.date === key)?.totalMinor ?? 0) - (before.last30Days.find((d) => d.date === key)?.totalMinor ?? 0);
check("INC-08", "30-day chart: 30 days, last one is today, zero-filled; today +220000, yesterday +250000, 3 days ago +300000, the 40-day-old order is not in it", after.last30Days.length === 30 && after.last30Days[29].date === TODAY && chartDelta(TODAY) === 220000 && chartDelta(YESTERDAY) === 250000 && chartDelta(addDays(TODAY, -3)) === 300000 && after.last30Days.every((d) => Number.isInteger(d.totalMinor) && d.totalMinor >= 0), `today ${chartDelta(TODAY)}, yesterday ${chartDelta(YESTERDAY)}`);
const ux = after.topByUnits.find((p) => p.name === `ZZ Rank Units ${run}`), ix = after.topByIncome.find((p) => p.name === `ZZ Rank Income ${run}`);
check("INC-09", "top products for the last 30 days: the 5000-unit product leads by units (5000 units), the 900000.00 product leads by income; the 40-day-old and the unpaid order are ignored", ux?.units === 5000 && ux.incomeMinor === 500000 && ix?.incomeMinor === 90000000 && ix.units === 1 && ![...after.topByUnits, ...after.topByIncome].some((p) => p.name.includes(`ZZ Rank Old ${run}`) || p.name.includes(`ZZ Rank Unpaid ${run}`)), `${ux?.units}/${ix?.incomeMinor}`);
check("INC-10", "orders-by-status counts include the seeded orders", (after.ordersByStatus.PENDING ?? 0) - (before.ordersByStatus.PENDING ?? 0) === 1 && (after.ordersByStatus.REFUNDED ?? 0) - (before.ordersByStatus.REFUNDED ?? 0) === 1 && (after.ordersByStatus.PROCESSING ?? 0) - (before.ordersByStatus.PROCESSING ?? 0) === 1);
check("INC-11", "to pack (PAID + PROCESSING) +3 and to deliver (SHIPPED) +1", after.toPack - before.toPack === 3 && after.toDeliver - before.toDeliver === 1, `${after.toPack - before.toPack}/${after.toDeliver - before.toDeliver}`);

// the same numbers are on the page, with the definition written out
const page = (await ADMIN.c.get("/admin")).text;
const stat = (name) => { const m = page.match(new RegExp(`data-stat="${name}"[^>]*>([^<]*)<`)); return m ? squash(m[1]) : ""; };
check("INC-12", "the Overview page shows today / week / month / all time exactly as the API (money formatted)", stat("income-today") === squash(money(after.income.todayMinor)) && stat("income-week") === squash(money(after.income.weekMinor)) && stat("income-month") === squash(money(after.income.monthMinor)) && stat("income-all") === squash(money(after.income.allTimeMinor)), `${stat("income-today")} ${stat("income-all")}`);
check("INC-13", "the page states the income definition (paid orders only, Sri Lanka time, refunds excluded, before PayHere fees)", /Refunded orders are not counted/.test(page) && /Sri Lanka time/.test(page) && /before PayHere/.test(page));
check("INC-14", "the chart has a text label for every bar and a table with the same numbers", (page.match(/class="adm-bar[^"]*"[^>]*aria-label="/g) ?? []).length === 30 && /Show the numbers/.test(page));

// ================================================================ counts & lists
{
  const p = `qa-dash-prod-${run}`;
  await db.query(`INSERT INTO "Product" (id,slug,name,description,category,currency,"priceMinor","stockQuantity","isPublished","updatedAt") VALUES ($1,$1,'Dash Low Stock','x product','Food','LKR',1000,3,true,now()), ($2,$2,'Dash Out Stock','x product','Food','LKR',1000,0,true,now())`, [p, `${p}-0`]);
  await db.query(`INSERT INTO "ContactMessage" (id,name,email,topic,message) VALUES ($1,'Dash Person','dash@example.test','Order','Where is my order, please?')`, [`qa-dash-msg-${run}`]);
  await db.query(`UPDATE "Order" SET "attentionNote"='Paid but out of stock: Dash Low Stock. Contact the customer or refund.' WHERE id=$1`, [O("A")]);
  const s = (await ADMIN.c.get("/api/admin/stats")).json.data;
  check("CNT-01", "low stock (1 to 5) and out-of-stock products are listed", s.lowStock.some((x) => x.name === "Dash Low Stock" && x.stockQuantity === 3) && s.outOfStock.some((x) => x.name === "Dash Out Stock"));
  check("CNT-02", "unresolved messages +1 and orders needing attention include the flagged order", s.openMessages - after.openMessages === 1 && s.needsAttention.some((x) => x.id === O("A")));
  const dbCounts = (await db.query(`SELECT (SELECT count(*) FROM "AdoptionListing" l JOIN "Pet" p ON p.id=l."petId" WHERE l.status='PENDING_REVIEW' AND p."isArchived"=false AND p."profileKind"='REHOME')::int AS pending, (SELECT count(*) FROM "User" WHERE "createdAt" > now() - interval '7 days')::int AS newc`)).rows[0];
  check("CNT-03", "adoption listings waiting and new customers (7 days) match the database", s.pendingListings === dbCounts.pending && s.newCustomers7d === dbCounts.newc, `${s.pendingListings}/${dbCounts.pending} ${s.newCustomers7d}/${dbCounts.newc}`);
  const pageNow = (await ADMIN.c.get("/admin")).text;
  check("CNT-04", "the Overview page links to the low-stock product and shows the attention order", pageNow.includes(`/admin/products?focus=${p}`) && pageNow.includes(O("A").slice(-8).toUpperCase()));
}

// ================================================================ Orders page, filters, detail, CSV
{
  // The list is paginated (25 per page) and other suites left orders in this database, so read every page.
  const allPages = async (query) => { let text = ""; for (let p = 1; p <= 40; p++) { const t = (await ADMIN.c.get(`/admin/orders?${query}${query ? "&" : ""}page=${p}`)).text; text += t; if (!/>Next</.test(t)) break; } return text; };
  const real = await allPages(""), unpaid = await allPages("view=unpaid");
  const sid = (n) => O(n).slice(-8).toUpperCase();
  check("ORD-01", "default view = real orders: paid/packing/shipped/delivered/refunded are listed, unpaid ones are not", ["A", "B", "C", "D", "E"].every((n) => real.includes(sid(n))) && !real.includes(sid("F")) && !real.includes(sid("G")));
  check("ORD-02", "the Unpaid view shows the pending and the cancelled-unpaid order and none of the paid ones", unpaid.includes(sid("F")) && unpaid.includes(sid("G")) && !unpaid.includes(sid("A")));
  const byNumber = (await ADMIN.c.get(`/admin/orders?q=${sid("B")}`)).text, byName = (await ADMIN.c.get("/admin/orders?q=Dash%20Buyer")).text, byPhone = (await ADMIN.c.get("/admin/orders?q=0771234567")).text, byEmail = (await ADMIN.c.get(`/admin/orders?q=${encodeURIComponent(CUSTOMER.email.slice(0, 20))}`)).text, none = (await ADMIN.c.get("/admin/orders?q=zzzz-no-such")).text;
  check("ORD-03", "search finds an order by number, by customer name, by phone (07x form) and by email; an unknown search finds nothing", byNumber.includes(sid("B")) && byName.includes(sid("A")) && byPhone.includes(sid("A")) && byEmail.includes(sid("A")) && /No orders match/.test(none));
  const day = (await ADMIN.c.get(`/admin/orders?from=${TODAY}&to=${TODAY}`)).text;
  check("ORD-04", "date filter (Sri Lanka days): today shows A, H, E and not B (yesterday 23:30)", day.includes(sid("A")) && day.includes(sid("H")) && day.includes(sid("E")) && !day.includes(sid("B")));
  const st = (await ADMIN.c.get("/admin/orders?view=SHIPPED")).text;
  check("ORD-05", "status filter SHIPPED shows only shipped orders", st.includes(sid("C")) && !st.includes(sid("A")));
  const detail = await ADMIN.c.get(`/admin/orders/${O("A")}`);
  check("ORD-06", "order detail shows the address, the phone, the attention note and the valid next steps", detail.status === 200 && /1 Dash Road/.test(detail.text) && /tel:\+94771234567/.test(detail.text) && /out of stock/.test(detail.text) && /Start packing/.test(detail.text));
  const pend = await ADMIN.c.get(`/admin/orders/${O("F")}`);
  check("ORD-07", "an unpaid order's detail offers no Ship, no Process and no Deliver (only Cancel)", pend.status === 200 && !/Mark as shipped|Start packing|Mark as delivered/.test(pend.text) && /Cancel order/.test(pend.text));
  const missing = await ADMIN.c.get("/admin/orders/does-not-exist");
  check("ORD-08", "an unknown order id is a 404", missing.status === 404);

  const csv = await ADMIN.c.get("/api/admin/orders/export");
  const lines = csv.text.replace(/^﻿/, "").trim().split(/\r?\n/);
  check("CSV-01", "the default CSV is a real CSV (header + rows), served as an attachment", csv.status === 200 && /text\/csv/.test(csv.headers.get("content-type") ?? "") && /attachment/.test(csv.headers.get("content-disposition") ?? "") && lines[0] === "Order number,Date (Sri Lanka time),Status,Total,Currency,Items,District", lines[0]);
  check("CSV-02", "the default export contains the paid orders and NO unpaid order", lines.some((l) => l.startsWith(sid("A"))) && !lines.some((l) => l.startsWith(sid("F")) || l.startsWith(sid("G"))));
  const csvUnpaid = (await ADMIN.c.get("/api/admin/orders/export?view=unpaid")).text;
  check("CSV-03", "view=unpaid exports the unpaid orders", csvUnpaid.includes(sid("F")) && csvUnpaid.includes(sid("G")) && !csvUnpaid.includes(sid("A")));
  const rowA = lines.find((l) => l.startsWith(sid("A")));
  check("CSV-04", "a row has the right total and status", /,PAID,1000\.00,LKR,5000,Colombo$/.test(rowA ?? ""), rowA);
  const rowC = lines.find((l) => l.startsWith(sid("C"))) ?? "";
  check("CSV-05", "a district starting with = is neutralised (no spreadsheet formula injection)", /,"?'=HYPERLINK/.test(rowC) && !/,=HYPERLINK/.test(rowC), rowC);
}

// ================================================================ delivery section
{
  await resetLimits();
  const list = (await ADMIN.c.get("/api/admin/delivery")).json;
  check("DLV-01", "the delivery list has 25 districts, no fee column (free delivery)", list.data.length === 25 && list.freeDelivery === true && list.data.every((d) => !("feeMinor" in d)));
  const strict = await ADMIN.c.patch("/api/admin/delivery", { district: "Kandy", active: true, feeLkr: 500 });
  check("DLV-02", "a fee can no longer be set (400)", strict.status === 400);
  const off = await ADMIN.c.patch("/api/admin/delivery", { district: "Kandy", active: false });
  const co = await CUSTOMER.c.post("/api/orders", { items: [{ productId: "x", quantity: 1 }], shipping: { firstName: "A", lastName: "B", phone: "0771234567", address: "1 Test Road", district: "Kandy", city: "Kandy" } });
  const pub = (await new Client().get("/api/delivery-rates")).json.data.map((d) => d.district);
  check("DLV-03", "switching a district off removes it from checkout (400, not in the public list)", off.status === 200 && co.status === 400 && !pub.includes("Kandy"), `${off.status}/${co.status}`);
  await ADMIN.c.patch("/api/admin/delivery", { district: "Kandy", active: true });
  const cust = await CUSTOMER.c.patch("/api/admin/delivery", { district: "Kandy", active: false });
  check("DLV-04", "a customer cannot change delivery districts (403)", cust.status === 403);
}

// ---------------------------------------------------------------- summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log("FAILED:"); for (const f of failed) console.log(`  ${f.id} ${f.name}`); }
await db.end();
process.exit(failed.length ? 1 : 0);
