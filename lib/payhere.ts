import { createHash, timingSafeEqual } from "node:crypto";

/**
 * PayHere (Sri Lanka) checkout helpers. https://support.payhere.lk/api-&-mobile-sdk/checkout-api
 * Env: PAYHERE_MERCHANT_ID, PAYHERE_MERCHANT_SECRET, PAYHERE_SANDBOX ("true" until you go live).
 * notify_url must be reachable from the internet (not localhost) for payments to be confirmed.
 */
const md5Upper = (value: string) => createHash("md5").update(value).digest("hex").toUpperCase();

export function payhereConfig() {
  const merchantId = process.env.PAYHERE_MERCHANT_ID;
  const secret = process.env.PAYHERE_MERCHANT_SECRET;
  if (!merchantId || !secret) return null;
  const sandbox = process.env.PAYHERE_SANDBOX !== "false";
  return { merchantId, secret, sandbox, checkoutUrl: sandbox ? "https://sandbox.payhere.lk/pay/checkout" : "https://www.payhere.lk/pay/checkout" };
}

/** Minor units → "1234.50" (PayHere wants exactly two decimals, no thousands separator). */
export const formatAmount = (minor: number) => (minor / 100).toFixed(2);

export function checkoutHash(merchantId: string, secret: string, orderId: string, amount: string, currency: string) {
  return md5Upper(merchantId + orderId + amount + currency + md5Upper(secret));
}

export function verifyNotifySignature(fields: { merchant_id: string; order_id: string; payhere_amount: string; payhere_currency: string; status_code: string; md5sig: string }, secret: string) {
  const expected = Buffer.from(md5Upper(fields.merchant_id + fields.order_id + fields.payhere_amount + fields.payhere_currency + fields.status_code + md5Upper(secret)));
  const given = Buffer.from(fields.md5sig.toUpperCase());
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Names (never values) of the PayHere settings that are missing from the environment. */
export const payhereMissing = () => ["PAYHERE_MERCHANT_ID", "PAYHERE_MERCHANT_SECRET"].filter((k) => !process.env[k]);
