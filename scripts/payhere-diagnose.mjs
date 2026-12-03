// Why does PayHere show "Unauthorized payment request"? This builds a real checkout form with the APP's own hash code for a dummy
// order and POSTs it to the PayHere checkout endpoint, once per browser address (Origin/Referer), then reports what PayHere answered.
// Nothing is charged and no order is created. The merchant secret is never printed.
//
//   npx tsx scripts/payhere-diagnose.mjs            (reads PAYHERE_* and APP_URL from .env)
//   npx tsx scripts/payhere-diagnose.mjs https://my-host.example   (also try this host)
//
// How to read the table: PayHere ties the Merchant Secret to a domain you add under Integrations > Add Domain/App.
// If only some hosts say "ok", add the host you really use (or the one that works) in the PayHere dashboard and copy THAT row's secret.
import "dotenv/config";
import { createHash } from "node:crypto";

const { checkoutHash, formatAmount, payhereConfig } = await import("../lib/payhere.ts");
const md5Upper = (v) => createHash("md5").update(v).digest("hex").toUpperCase();

const config = payhereConfig();
if (!config) {
  console.error("PayHere is not configured: set PAYHERE_MERCHANT_ID and PAYHERE_MERCHANT_SECRET in .env (names only shown here).");
  process.exit(1);
}
const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");

// ---- 1. the settings (never the secret) ----
const odd = (v) => ({ leadingOrTrailingSpace: v !== v.trim(), hasQuote: /["']/.test(v), hasCarriageReturn: v.includes("\r"), hasNewline: v.includes("\n") });
console.log("== Settings (the secret is never printed)");
console.log(`merchant id : starts with "${config.merchantId.slice(0, 3)}", ${config.merchantId.length} characters, digits only: ${/^\d+$/.test(config.merchantId)}, odd characters: ${JSON.stringify(odd(config.merchantId))}`);
console.log(`secret      : ${config.secret.length} characters, odd characters: ${JSON.stringify(odd(config.secret))}`);
console.log(`sandbox flag: ${config.sandbox ? "true (sandbox)" : "false (LIVE)"}  -> ${config.checkoutUrl}`);
console.log(`APP_URL     : ${appUrl}`);

// ---- 2. the form, built exactly like app/api/orders/route.ts, and the hash checked two ways ----
const orderId = "DIAG1234", amount = formatAmount(10000), currency = "LKR";
const appHash = checkoutHash(config.merchantId, config.secret, orderId, amount, currency);
const independentHash = md5Upper(config.merchantId + orderId + amount + currency + md5Upper(config.secret));
console.log("\n== Hash");
console.log(`amount "${amount}", currency "${currency}"; app hash equals the independent md5 implementation: ${appHash === independentHash}`);
const fields = {
  merchant_id: config.merchantId, return_url: `${appUrl}/?order=${orderId}`, cancel_url: `${appUrl}/?order=cancelled`, notify_url: `${appUrl}/api/payments/payhere/notify`,
  order_id: orderId, items: "Diagnostic item", currency, amount,
  first_name: "Diag", last_name: "Test", email: "diag@example.test", phone: "+94771234567", address: "1 Test Road", city: "Colombo", country: "Sri Lanka", hash: appHash
};

// ---- 3. what PayHere answers for each browser address ----
const extra = process.argv.slice(2).filter((a) => /^https?:\/\//.test(a)).map((a) => a.replace(/\/+$/, ""));
const hosts = [null, "https://dodoo.local:3000", "http://dodoo.local:3000", "https://localhost:3000", "http://localhost:3000", ...extra];
const rows = [];
// A realistic order (long id, big amount, long item text, +94 phone) from dodoo.local, like the real shop sends it
const realAmount = formatAmount(2379000), realId = "cmx6ydvj50056how98rmfqimf";
const realistic = { ...fields, order_id: realId, amount: realAmount, items: "Good dog, good treats, A very cozy bed, The everyday walk set", return_url: `${appUrl}/?order=${realId}`, notify_url: `${appUrl}/api/payments/payhere/notify`, hash: checkoutHash(config.merchantId, config.secret, realId, realAmount, currency) };
for (const [label, host, form] of [...hosts.map((h) => [h ?? "(none)", h, fields]), ["dodoo.local, realistic order", "https://dodoo.local:3000", realistic], ["localhost, realistic order", "https://localhost:3000", realistic]]) {
  const headers = { "content-type": "application/x-www-form-urlencoded", ...(host ? { origin: host, referer: `${host}/` } : {}) };
  try {
    // PayHere rate-limits quick repeats (HTTP 429): pause between requests and retry a few times
    let res;
    for (let attempt = 0; attempt < 4; attempt++) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 8000));
      res = await fetch(config.checkoutUrl, { method: "POST", headers, body: new URLSearchParams(form), redirect: "manual" });
      if (res.status !== 429) break;
    }
    const text = await res.text();
    const unauthorized = /unauthorized payment request/i.test(text);
    const title = (text.match(/ph-merchant-title">([^<]*)</) ?? [])[1]?.trim() ?? "";
    const cardForm = /Bank Card|cardNumber|card_number|Pay with/i.test(text);
    rows.push({ host: label, http: res.status, result: unauthorized ? "UNAUTHORIZED" : cardForm ? "ok (payment page)" : "other", account: title || "-" });
  } catch (error) {
    rows.push({ host: label, http: "-", result: `network error: ${error.message}`, account: "-" });
  }
}
console.log("\n== PayHere's answer per browser address");
const w = Math.max(...rows.map((r) => r.host.length));
for (const r of rows) console.log(`${r.host.padEnd(w)}  HTTP ${String(r.http).padEnd(3)}  ${r.result.padEnd(20)} account: ${r.account}`);

const bad = rows.filter((r) => r.result === "UNAUTHORIZED").length;
const unknown = rows.filter((r) => r.result === "other" || r.result.startsWith("network")).length;
console.log("\n== Reading");
if (unknown) {
  console.log(`${unknown} of ${rows.length} requests got no usable answer (HTTP 429 means PayHere is rate-limiting this address: wait 5-10 minutes and run again). The result is inconclusive.`);
  process.exit(3);
} else if (bad === 0) console.log("PayHere accepts the request from every address tried: the code and the account are fine.");
else if (bad === rows.length) console.log("PayHere refuses from every address: check that the merchant id and secret belong together and are for the SANDBOX (flag above), and that this sandbox account has the domain you use added and approved.");
else console.log("PayHere accepts some addresses and refuses others: the hash is correct, the account setup is the cause. In the PayHere dashboard go to Integrations > Add Domain/App, add the address you really use, wait until it shows Active, copy the Merchant Secret of THAT row into PAYHERE_MERCHANT_SECRET in .env, restart the server and open the shop from exactly that address. See docs/PAYHERE-SETUP.md.");
process.exit(bad === 0 ? 0 : 2);
