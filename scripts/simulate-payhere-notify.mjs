// Pretends to be PayHere's server: sends a payment notification for one order to your local site.
// PayHere's servers cannot reach http://localhost or http://dodoo.local (they are names for YOUR computer), so after paying in the
// sandbox, or to test the whole delivery flow, use this to deliver the notification yourself.
//
//   node scripts/simulate-payhere-notify.mjs <orderId> [statusCode] [--bad-signature] [--bad-merchant] [--bad-amount] [--bad-currency]
//   statusCode: 2 = paid (default), 0 = pending, -1 = cancelled, -2 = failed, -3 = charged back
//   The --bad-* flags send a deliberately wrong value: the site must answer 400 and change nothing (use them to prove it).
//   Optional: BASE_URL=http://localhost:3000 (default).  Reads PAYHERE_* and DATABASE_URL from .env. The secret is used to sign and never printed.
import "dotenv/config";
import { createHash } from "node:crypto";
import pg from "pg";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [orderId, status = "2"] = args.filter((a) => !a.startsWith("--"));
const KNOWN = new Set(["--bad-signature", "--bad-merchant", "--bad-amount", "--bad-currency"]);
const unknown = [...flags].filter((f) => !KNOWN.has(f));
const merchantId = process.env.PAYHERE_MERCHANT_ID, secret = process.env.PAYHERE_MERCHANT_SECRET;
const missing = [["PAYHERE_MERCHANT_ID", merchantId], ["PAYHERE_MERCHANT_SECRET", secret], ["DATABASE_URL", process.env.DATABASE_URL]].filter(([, v]) => !v).map(([k]) => k);
if (!orderId || missing.length || unknown.length || !["2", "0", "-1", "-2", "-3"].includes(status)) {
  console.error(missing.length ? `Missing in .env: ${missing.join(", ")}` : unknown.length ? `Unknown option: ${unknown.join(", ")}` : "Usage: node scripts/simulate-payhere-notify.mjs <orderId> [2|0|-1|-2|-3] [--bad-signature] [--bad-merchant] [--bad-amount] [--bad-currency]");
  process.exit(1);
}
const md5 = (x) => createHash("md5").update(x).digest("hex").toUpperCase();

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query(`SELECT "totalMinor", currency, status FROM "Order" WHERE id = $1`, [orderId]);
await db.end();
if (!rows.length) { console.error(`No order with id ${orderId}. (My orders shows the last 8 characters; use the full id from the database.)`); process.exit(1); }

// The signature is computed over the values PayHere would really send. A --bad-* flag then changes one value AFTER signing
// (or signs with something else), which the site must detect.
const realAmount = (rows[0].totalMinor / 100).toFixed(2), realCurrency = rows[0].currency;
const sentMerchant = flags.has("--bad-merchant") ? "9999999" : merchantId;
const sentAmount = flags.has("--bad-amount") ? "1.00" : realAmount;
const sentCurrency = flags.has("--bad-currency") ? (realCurrency === "USD" ? "LKR" : "USD") : realCurrency;
const signature = flags.has("--bad-signature") ? "0".repeat(32) : md5(sentMerchant + orderId + sentAmount + sentCurrency + status + md5(secret));
const body = new URLSearchParams({
  merchant_id: sentMerchant, order_id: orderId, payment_id: `sim-${orderId.slice(-10)}`, payhere_amount: sentAmount, payhere_currency: sentCurrency, status_code: status, md5sig: signature
});
const base = process.env.BASE_URL ?? "http://localhost:3000";
const res = await fetch(`${base}/api/payments/payhere/notify`, { method: "POST", body });
const label = [...flags].length ? ` [${[...flags].join(" ")}]` : "";
console.log(`Order was ${rows[0].status}. Notify (status ${status}, ${sentCurrency} ${sentAmount})${label} -> HTTP ${res.status} ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
