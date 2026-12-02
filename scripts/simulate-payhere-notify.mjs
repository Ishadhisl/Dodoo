// Pretends to be PayHere's server: sends a correctly signed payment notification for one order to your local site.
// PayHere cannot reach http://localhost, so after paying in the sandbox use this to mark the order PAID locally.
//
//   node scripts/simulate-payhere-notify.mjs <orderId> [statusCode]
//   statusCode: 2 = paid (default), 0 = pending, -1 = cancelled, -2 = failed, -3 = charged back
//   Optional: BASE_URL=http://localhost:3000 (default).  Reads PAYHERE_* and DATABASE_URL from .env (never printed).
import "dotenv/config";
import { createHash } from "node:crypto";
import pg from "pg";

const [orderId, status = "2"] = process.argv.slice(2);
const merchantId = process.env.PAYHERE_MERCHANT_ID, secret = process.env.PAYHERE_MERCHANT_SECRET;
const missing = [["PAYHERE_MERCHANT_ID", merchantId], ["PAYHERE_MERCHANT_SECRET", secret], ["DATABASE_URL", process.env.DATABASE_URL]].filter(([, v]) => !v).map(([k]) => k);
if (!orderId || missing.length) {
  console.error(missing.length ? `Missing in .env: ${missing.join(", ")}` : "Usage: node scripts/simulate-payhere-notify.mjs <orderId> [statusCode]");
  process.exit(1);
}
const md5 = (x) => createHash("md5").update(x).digest("hex").toUpperCase();

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query(`SELECT "totalMinor", currency, status FROM "Order" WHERE id = $1`, [orderId]);
await db.end();
if (!rows.length) { console.error(`No order with id ${orderId}. (My orders shows the last 8 characters; use the full id from the browser address after PayHere, or from the database.)`); process.exit(1); }

const amount = (rows[0].totalMinor / 100).toFixed(2), currency = rows[0].currency;
const body = new URLSearchParams({
  merchant_id: merchantId, order_id: orderId, payment_id: `sim-${orderId.slice(-10)}`, payhere_amount: amount, payhere_currency: currency, status_code: status,
  md5sig: md5(merchantId + orderId + amount + currency + status + md5(secret))
});
const base = process.env.BASE_URL ?? "http://localhost:3000";
const res = await fetch(`${base}/api/payments/payhere/notify`, { method: "POST", body });
console.log(`Order was ${rows[0].status}. Notify (status ${status}, ${currency} ${amount}) -> HTTP ${res.status} ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
