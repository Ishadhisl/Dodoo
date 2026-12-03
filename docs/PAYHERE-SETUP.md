# PayHere setup and the "Unauthorized payment request" error

## What the error means
PayHere shows **"Unauthorized payment request – This is a merchant's error"** when it cannot accept the checkout request. For Dodoo it was **not** a code problem: the hash is correct (the diagnosis script checks it against an independent implementation).

PayHere ties the **Merchant Secret to the domain you registered** (Integrations → Add Domain/App). It looks at which address the customer's browser comes from. If that address is not the registered one, the secret does not match and PayHere refuses.

## The result of the diagnosis (sandbox, run on 2026-12-03)
| Browser address | PayHere answer |
|---|---|
| (none) | accepted |
| `https://dodoo.local:3000` | accepted (also with a realistic order: long order id, big amount, long item text) |
| `http://dodoo.local:3000` | accepted |
| `https://localhost:3000` | **Unauthorized payment request** |
| `http://localhost:3000` | **Unauthorized payment request** |

The merchant secret in `.env` belongs to the domain **`dodoo.local`**. The Next.js dev server also prints `https://localhost:3000`; opening the shop there makes PayHere see the host `localhost` and refuse.

## What to do (no PayHere change needed)
1. Start the shop with `npm run dev:https`.
2. Open **`https://dodoo.local:3000`**, never `localhost` and never the LAN address.
3. The shop now also checks this itself: if the page is opened at another address it says "Payments only work when the shop is opened at https://dodoo.local:3000" instead of sending the customer to the PayHere error page.

## If you would rather test on `localhost`
In the PayHere **sandbox** account: Integrations → **Add Domain/App** → enter `localhost` → wait until it shows **Active** → copy the Merchant Secret **of the `localhost` row** into `PAYHERE_MERCHANT_SECRET` in `.env` yourself (never paste it into a chat) → set `APP_URL` and `BETTER_AUTH_URL` to that address → restart. One secret works for one domain at a time. PayHere may not approve a `.local` name for the live account; `localhost` is the fallback for local testing.

## Check it again at any time
```
npx tsx scripts/payhere-diagnose.mjs
```
It prints the merchant id (first 3 characters only), whether any setting has stray spaces or quotes, whether you are on the sandbox, and PayHere's answer for each browser address. The secret is never printed. A `429` answer means PayHere is rate-limiting you: wait 5 to 10 minutes.

## Local payments never reach your computer
PayHere's servers cannot call `https://dodoo.local:3000` or `localhost`. After paying on the sandbox page the order stays *Waiting for payment* until you send the confirmation yourself:
```
node scripts/simulate-payhere-notify.mjs <orderId> 2
```
Only then does the order become Paid, stock go down, and the confirmation email go out. This is how every local end-to-end test works.

## Going live (checklist)
- [ ] PayHere **live** merchant account approved.
- [ ] Your real domain added and approved under Integrations; copy **that row's** secret.
- [ ] `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET` are the live values and `PAYHERE_SANDBOX=false`. Never reuse the sandbox secret.
- [ ] `APP_URL` is the real `https://` domain, and `APP_URL/api/payments/payhere/notify` is reachable from the internet.
- [ ] One real low-value payment tested, then refunded in the PayHere dashboard and marked refunded in Dodoo.
