// Gate checks for: photo upload (Job 3), admin product edit / order management / delivery fees (Job 6).
// Called from regression.mjs with its helpers: check, Client, db, BASE, mailsTo, E (admin), C and D (normal users).
import crypto from "node:crypto";
import sharp from "sharp";

export async function run({ check, db, BASE, mailsTo, E, C, D, verifiedUser }) {
  const md5 = (x) => crypto.createHash("md5").update(x).digest("hex").toUpperCase();
  const secret = process.env.PAYHERE_MERCHANT_SECRET;
  const stockOf = async (id) => (await db.query(`SELECT "stockQuantity" FROM "Product" WHERE id=$1`, [id])).rows[0].stockQuantity;
  const form = (buf, name = "photo.jpg", type = "image/jpeg") => { const fd = new FormData(); fd.append("file", new Blob([buf], { type }), name); return fd; };

  // ---------------- Job 3: uploads ----------------
  const px = { create: { width: 400, height: 300, channels: 3, background: "#88aa44" } };
  const jpeg = await sharp(px).jpeg().withMetadata({ exif: { IFD0: { Copyright: "SECRET-EXIF-MARK" } } }).toBuffer();
  const png = await sharp(px).png().toBuffer();
  const webp = await sharp(px).webp().toBuffer();
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#123456" } }).jpeg().toBuffer();
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(2000, 7)]);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const six = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(6 * 1024 * 1024)]);

  check("UPLOAD", "visitors cannot upload (401)", (await new E.c.constructor().req("POST", "/api/admin/media", form(jpeg))).status === 401);
  check("UPLOAD", "normal owner cannot upload to the admin API (403)", (await C.c.req("POST", "/api/admin/media", form(jpeg))).status === 403);
  const up = {};
  for (const [name, buf, type] of [["jpeg", jpeg, "image/jpeg"], ["png", png, "image/png"], ["webp", webp, "image/webp"]]) {
    const r = await E.c.req("POST", "/api/admin/media", form(buf, `a.${name}`, type));
    up[name] = r.json?.data;
    check("UPLOAD", `${name.toUpperCase()} accepted and stored as media/<uuid>.webp`, r.status === 201 && /^media\/[0-9a-f-]{36}\.webp$/.test(r.json.data.key), String(r.status));
  }
  check("UPLOAD", "an .exe renamed .jpg is rejected (415)", (await E.c.req("POST", "/api/admin/media", form(exe, "evil.jpg"))).status === 415);
  check("UPLOAD", "an SVG is rejected (415)", (await E.c.req("POST", "/api/admin/media", form(svg, "x.svg", "image/svg+xml"))).status === 415);
  check("UPLOAD", "a 6 MB file is rejected (413)", (await E.c.req("POST", "/api/admin/media", form(six))).status === 413);
  check("UPLOAD", "missing file is rejected (400)", (await E.c.req("POST", "/api/admin/media", new FormData())).status === 400);
  const served = await fetch(BASE + up.jpeg.url);
  const body = Buffer.from(await served.arrayBuffer());
  const meta = await sharp(body).metadata();
  check("UPLOAD", "uploaded photo is served as WebP with long cache + nosniff", served.status === 200 && served.headers.get("content-type") === "image/webp" && /max-age=31536000/.test(served.headers.get("cache-control")) && served.headers.get("x-content-type-options") === "nosniff");
  check("UPLOAD", "EXIF metadata is stripped", !meta.exif && !body.includes(Buffer.from("SECRET-EXIF-MARK")));
  const resized = await sharp(Buffer.from(await (await fetch(BASE + (await E.c.req("POST", "/api/admin/media", form(big))).json.data.url)).arrayBuffer())).metadata();
  check("UPLOAD", "large photos are shrunk to 1600 px", Math.max(resized.width, resized.height) === 1600);
  for (const bad of ["/media/..%2f.env", "/media/%2e%2e/%2e%2e/.env", "/media/nope.webp", "/media/00000000-0000-0000-0000-000000000000.webp", "/media/a/b.webp"]) {
    check("UPLOAD", `${bad} -> 404`, (await fetch(BASE + bad)).status === 404);
  }

  // product with an uploaded photo shows up in the shop; edit + unpublish + delete
  const created = await E.c.post("/api/admin/products", { name: "QA Upload Toy", description: "A toy used to test photo upload.", category: "Toys", priceLkr: 1500, stockQuantity: 5, images: [up.png.key], suitableFor: ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"], publish: true });
  const pid = created.json?.data?.id;
  const shop = (await new E.c.constructor().get("/api/products")).json.data.find((p) => p.id === pid);
  check("UPLOAD", "product created with an uploaded photo shows it in the shop", created.status === 201 && shop?.imageKeys?.[0] === up.png.url, shop?.imageKeys?.[0]);
  check("UPLOAD", "product accepts all 6 species", shop?.suitableFor?.length === 6);
  check("UPLOAD", "bad image reference rejected (400)", (await E.c.post("/api/admin/products", { name: "QA Bad Image", description: "Image reference is not valid.", category: "Toys", priceLkr: 10, stockQuantity: 1, images: ["javascript:alert(1)"] })).status === 400);
  // The home page shows 6 products. Other QA suites share this throw-away database, so hide every other product first.
  await db.query(`UPDATE "Product" SET "isPublished"=false WHERE id<>$1`, [pid]);
  const home = await (await fetch(BASE + "/")).text();
  check("UPLOAD", "the home page shows the uploaded product photo", home.includes(up.png.url));
  await db.query(`UPDATE "Product" SET "isPublished"=true WHERE id<>$1`, [pid]); // restore for the next checks

  // ---------------- Job 6: products ----------------
  check("ADMIN", "non-staff cannot edit products (403)", (await C.c.patch(`/api/admin/products/${pid}`, { name: "Hacked" })).status === 403);
  check("ADMIN", "non-staff cannot delete products (403)", (await C.c.del(`/api/admin/products/${pid}`)).status === 403);
  const edit = await E.c.patch(`/api/admin/products/${pid}`, { name: "QA Upload Toy v2", priceLkr: 2000, stockQuantity: 9 });
  const after = (await new E.c.constructor().get("/api/products")).json.data.find((p) => p.id === pid);
  check("ADMIN", "admin edits name, price and stock", edit.status === 200 && after.name === "QA Upload Toy v2" && after.priceMinor === 200000 && after.stockQuantity === 9);
  await E.c.patch(`/api/admin/products/${pid}`, { publish: false });
  check("ADMIN", "unpublished product disappears from the shop", !(await new E.c.constructor().get("/api/products")).json.data.some((p) => p.id === pid));
  const del = await E.c.del(`/api/admin/products/${pid}`);
  check("ADMIN", "a product nobody ordered can be deleted", del.status === 200 && del.json.data.deleted === true);

  // a PAID order for the lifecycle tests
  const products = (await new E.c.constructor().get("/api/products")).json.data;
  const prod = products[2];
  const ship = { firstName: "Q", lastName: "A", phone: "0771234567", address: "9 Lifecycle Road", district: "Matara", city: "Matara" };
  const order = async (client, qty = 1) => (await client.post("/api/orders", { items: [{ productId: prod.id, quantity: qty }], shipping: ship })).json?.data?.checkout?.fields;
  const pay = (f) => fetch(`${BASE}/api/payments/payhere/notify`, { method: "POST", body: new URLSearchParams({ merchant_id: f.merchant_id, order_id: f.order_id, payment_id: `pay-${f.order_id}`, payhere_amount: f.amount, payhere_currency: f.currency, status_code: "2", md5sig: md5(f.merchant_id + f.order_id + f.amount + f.currency + "2" + md5(secret)) }) });

  const f1 = await order(D.c);
  await pay(f1);
  const usedDel = await E.c.del(`/api/admin/products/${prod.id}`);
  check("ADMIN", "a product that was ordered is only unpublished, not deleted", usedDel.status === 200 && usedDel.json.data.deleted === false && usedDel.json.data.unpublished === true);
  await E.c.patch(`/api/admin/products/${prod.id}`, { publish: true });

  // ---------------- Job 6: orders ----------------
  check("ADMIN", "normal user cannot list admin orders (403)", (await D.c.get("/api/admin/orders")).status === 403);
  check("ADMIN", "visitors cannot list admin orders (401)", (await new E.c.constructor().get("/api/admin/orders")).status === 401);
  const list = await E.c.get("/api/admin/orders?status=PAID");
  const mine = list.json?.data?.find((o) => o.id === f1.order_id);
  check("ADMIN", "admin sees the order with items and delivery address", !!mine && mine.shippingAddress.district === "Matara" && mine.items.length === 1 && !!mine.user.email);
  const step = (id, body) => E.c.patch(`/api/admin/orders/${id}`, body);
  check("ADMIN", "non-staff cannot change an order (403)", (await D.c.patch(`/api/admin/orders/${f1.order_id}`, { status: "DELIVERED" })).status === 403);
  check("ADMIN", "PAID cannot jump straight to DELIVERED (409)", (await step(f1.order_id, { status: "DELIVERED" })).status === 409);
  check("ADMIN", "PAID -> PROCESSING", (await step(f1.order_id, { status: "PROCESSING" })).status === 200);
  check("ADMIN", "SHIPPED needs courier + tracking number (400)", (await step(f1.order_id, { status: "SHIPPED" })).status === 400);
  const shipped = await step(f1.order_id, { status: "SHIPPED", carrier: "Pronto", trackingNumber: "PR123456" });
  check("ADMIN", "PROCESSING -> SHIPPED with tracking", shipped.status === 200);
  const customer = (await db.query(`SELECT u.email FROM "Order" o JOIN "User" u ON u.id=o."userId" WHERE o.id=$1`, [f1.order_id])).rows[0].email;
  await new Promise((r) => setTimeout(r, 1500));
  const mailList = await mailsTo(customer);
  check("ADMIN", "customer is emailed the tracking number", mailList.some((m) => /on its way/.test(m.Subject)), mailList.map((m) => m.Subject).join(" | "));
  const mineOrders = (await D.c.get("/api/orders")).json.data.find((o) => o.id === f1.order_id);
  check("ADMIN", "customer sees status and tracking in My orders", mineOrders.status === "SHIPPED" && mineOrders.trackingNumber === "PR123456" && mineOrders.carrier === "Pronto");
  check("ADMIN", "SHIPPED order cannot be cancelled (409)", (await step(f1.order_id, { status: "CANCELLED" })).status === 409);
  check("ADMIN", "SHIPPED -> DELIVERED", (await step(f1.order_id, { status: "DELIVERED" })).status === 200);
  check("ADMIN", "DELIVERED cannot go back to PROCESSING (409)", (await step(f1.order_id, { status: "PROCESSING" })).status === 409);
  check("ADMIN", "DELIVERED -> REFUNDED (after refunding in PayHere)", (await step(f1.order_id, { status: "REFUNDED" })).status === 200);
  check("ADMIN", "every order change is audit-logged", (await db.query(`SELECT count(*)::int n FROM "AuditLog" WHERE resource='order' AND "resourceId"=$1 AND "actorId" IS NOT NULL`, [f1.order_id])).rows[0].n >= 5);
  // cancel before shipping gives the stock back
  const f2 = await order(D.c, 2);
  await pay(f2);
  const stockPaid = await stockOf(prod.id);
  check("ADMIN", "PAID order can be cancelled before shipping", (await step(f2.order_id, { status: "CANCELLED" })).status === 200);
  check("ADMIN", "cancelling puts the stock back", (await stockOf(prod.id)) === stockPaid + 2, `${stockPaid} -> ${await stockOf(prod.id)}`);
  const f3 = await order(D.c);
  check("ADMIN", "an unpaid order cannot be marked REFUNDED (409)", (await step(f3.order_id, { status: "REFUNDED" })).status === 409);
  const stockPending = await stockOf(prod.id);
  check("ADMIN", "an unpaid order can be cancelled; its stock was never taken, so stock is unchanged", (await step(f3.order_id, { status: "CANCELLED" })).status === 200 && (await stockOf(prod.id)) === stockPending);

  // ---------------- Job 6: delivery fees ----------------
  check("ADMIN", "normal user cannot read delivery fees (403)", (await D.c.get("/api/admin/delivery")).status === 403);
  check("ADMIN", "normal user cannot change delivery fees (403)", (await D.c.patch("/api/admin/delivery", { district: "Matara", feeLkr: 1 })).status === 403);
  const rates = await E.c.get("/api/admin/delivery");
  check("ADMIN", "admin sees all 25 districts", rates.status === 200 && rates.json.data.length === 25);
  check("ADMIN", "negative fee rejected (400)", (await E.c.patch("/api/admin/delivery", { district: "Matara", feeLkr: -5 })).status === 400);
  check("ADMIN", "a delivery fee can no longer be set: delivery is free (400)", (await E.c.patch("/api/admin/delivery", { district: "Matara", feeLkr: 650.5 })).status === 400);
  const f4 = await order(D.c);
  check("ADMIN", "Matara checkout is free (shipping 0)", (await db.query(`SELECT "shippingMinor" FROM "Order" WHERE id=$1`, [f4.order_id])).rows[0].shippingMinor === 0);
  await E.c.patch("/api/admin/delivery", { district: "Matara", active: false });
  check("ADMIN", "switching a district off blocks checkout there (400)", (await D.c.post("/api/orders", { items: [{ productId: prod.id, quantity: 1 }], shipping: ship })).status === 400);
  await E.c.patch("/api/admin/delivery", { district: "Matara", active: true });
  // ---------------- Part A: every admin route is locked ----------------
  const anon = () => new E.c.constructor();
  const routes = [["GET", "/api/admin/listings"], ["GET", "/api/admin/products"], ["GET", "/api/admin/orders"], ["GET", "/api/admin/providers"], ["GET", "/api/admin/holidays"], ["GET", "/api/admin/delivery"], ["GET", "/api/admin/messages"], ["GET", "/api/admin/articles"], ["GET", "/api/admin/client-ip"],
    ["POST", "/api/admin/products"], ["POST", "/api/admin/providers"], ["POST", "/api/admin/holidays"], ["POST", "/api/admin/closures"], ["POST", "/api/admin/articles"], ["POST", "/api/admin/messages"], ["PATCH", "/api/admin/delivery"],
    ["PATCH", "/api/admin/orders/x"], ["PATCH", "/api/admin/products/x"], ["DELETE", "/api/admin/products/x"], ["PATCH", "/api/admin/providers/x"], ["DELETE", "/api/admin/holidays/x"], ["DELETE", "/api/admin/closures/x"], ["POST", "/api/admin/listings/x"]];
  const bad = [];
  for (const [m, p] of routes) {
    const body = m === "GET" || m === "DELETE" ? undefined : {};
    const a = await anon().req(m, p, body), o = await C.c.req(m, p, body), s2 = await E.c.req(m, p, body);
    if (a.status !== 401 || o.status !== 403 || [401, 403].includes(s2.status)) bad.push(`${m} ${p}: signed-out ${a.status}, owner ${o.status}, admin ${s2.status}`);
  }
  for (const [p, c] of [["/api/admin/media", anon()], ["/api/admin/media", C.c]]) { const r = await c.req("POST", p, form(jpeg)); if (r.status !== (c === C.c ? 403 : 401)) bad.push(`POST ${p}: ${r.status}`); }
  check("PARTA", `all ${routes.length + 2} admin routes: 401 signed out, 403 as owner, not blocked for admin`, bad.length === 0, bad.join(" | "));
  // The address the server reads for rate limits (no TRUSTED_* settings in QA: the right-most x-forwarded-for entry, which the client sets here).
  const ipInfo = await E.c.get("/api/admin/client-ip");
  check("PARTA", "admin can see how the server reads the visitor address", ipInfo.status === 200 && ipInfo.json.resolved === E.c.ip && ipInfo.json.headers["x-forwarded-for"] === E.c.ip, JSON.stringify(ipInfo.json));

  // ---------------- Part A: Sri Lankan mobile numbers ----------------
  await db.query(`UPDATE "Product" SET "stockQuantity"=50 WHERE id=$1`, [prod.id]);   // earlier lifecycle checks used the stock up
  const G = await verifiedUser("PhoneG");
  const stored = [];
  for (const phone of ["0719062507", "071 906 2507", "+94719062507"]) {
    const f = await order2(G.c, phone);
    stored.push(f ? (await db.query(`SELECT "shippingAddress"->>'phone' AS p FROM "Order" WHERE id=$1`, [f.order_id])).rows[0].p : "REJECTED");
  }
  check("PARTA", "0719062507 / 071 906 2507 / +94719062507 are accepted and stored as +94719062507", stored.every((p) => p === "+94719062507"), stored.join(","));
  const rej = [];
  for (const phone of ["0112345678", "12345"]) rej.push((await G.c.post("/api/orders", { items: [{ productId: prod.id, quantity: 1 }], shipping: { ...ship, phone } })).status);
  check("PARTA", "landline 0112345678 and 12345 are rejected (400)", rej.every((x) => x === 400), rej.join(","));
  async function order2(client, phone) { const r = await client.post("/api/orders", { items: [{ productId: prod.id, quantity: 1 }], shipping: { ...ship, phone } }); return r.json?.data?.checkout?.fields; }
}
