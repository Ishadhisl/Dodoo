# Dodoo - FINISH + VERIFY PROMPT (2026-12-02, second pass)

You are the senior full-stack engineer on Dodoo (Next.js 16 app in `C:\Users\ishad\Projects\Dodoo-app`, branch `master`). A previous run of CLAUDE.md (the FAST prompt) stopped half-way. Your job now: (A) VERIFY what it built, (B) FINISH what it skipped, (C) prove everything works in the real browser. Do it in one run, in order, without stopping, except for the one owner step in Part D.

## Rules
1. Never run `git commit/push/reset`, `docker compose down -v`, `prisma migrate reset`, `npm run db:seed`. Never print `.env` values (key names only). Never ask the owner to paste secrets into the chat.
2. Read `node_modules/next/dist/docs/` before Next.js code (AGENTS.md). Keep the architecture: `public/landing.html` + `public/app.js` (vanilla JS) + `app/globals.css`; admin stays the modal in `app.js`.
3. Small targeted edits. After every part: `npm run typecheck && npm run lint && npm run build`. Fix and continue. Stop only if one failure survives 3 honest attempts.
4. Show real command output as evidence. Never write "done", "works" or "fixed" without a command result or a browser check behind it.
5. If `npm run dev` is running on port 3000, restart it after changes so the browser does not show old code. Tell the owner to hard-refresh (Ctrl+Shift+R) and clear the old service worker if any.

## What is on disk now (checked 2026-12-02 20:40)
DONE in code (needs verification): migration `20261204000100_fast_build` (DeliveryRate, Holiday, ProviderClosure, Order.stockReserved/expiresAt/tracking), `lib/storage.ts`, `lib/image-pipeline.ts`, `lib/media-url.ts`, `app/media/[...key]`, `api/admin/media`, `api/admin/products/[id]`, `api/admin/orders` + `[id]`, `api/admin/delivery`, `api/admin/holidays`, `api/admin/closures`, `api/admin/providers/[id]`, `api/pets/[id]/photo`, `api/cron/orders`, district + Sri Lankan phone normalisation in `api/orders`, stock reservation in orders + notify, hours with Poya/holiday in `lib/hours.ts`, admin modal sections for holidays/closures/hours.
NOT DONE:
- Job 1 completely: cart icon is still the Unicode `▱` in `public/landing.html` (all other glyph icons too); no SVG sprite, no `scripts/check-images.mjs`, no `public/samples/`, no image `error` fallback in `app.js`, no `assets/CREDITS.md`.
- Admin UI in `app.js` never calls `api/admin/orders`, `api/admin/media`, `api/admin/delivery` or the product PATCH/DELETE: the APIs exist but the admin cannot use them. Only one `type="file"` input exists.
- Job 7 completely: no `public/sw.js`, no `/offline`, no install button, no `docs/ANDROID.md`.
- Payment shows "Online payment is not set up yet": `.env` has NO `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET`, `PAYHERE_SANDBOX` (it still has unused `STRIPE_*` keys). This is config, not a code bug. See Part D.

## Part A - Verify what exists (do this first, report a PASS/FAIL table)
1. `npx prisma migrate status` shows all 5 migrations applied; `DeliveryRate` has 25 rows.
2. With `npm run dev` running and a test admin + test owner account (create through the normal sign-up flow, verify via Mailpit `http://localhost:8025`, promote with `npm run make-admin -- <email>`), check with `curl` or a small `tsx` script:
   - every `/api/admin/*` route: 401 signed out, 403 as OWNER, 2xx as ADMIN;
   - media upload: JPEG/PNG/WebP accepted and served from `/media/...` as WebP; `.exe` renamed `.jpg`, 6 MB file, SVG rejected; `/media/../.env` 404;
   - orders: signed-out 401; phone `0719062507`, `071 906 2507`, `+94719062507` accepted and stored as `+94719062507`; `0112345678` (landline) and `12345` rejected; inactive district 400; fee follows the district; last unit cannot be bought twice; `/api/cron/orders` with Bearer `CRON_SECRET` restores stock of expired orders;
   - hours: a `tsx` test of `openStatus` for normal day, split shift, overnight Mon 20:00-02:00 at Tue 01:00, 24 h, closed, Poya (provider flag on/off), public holiday, closure, custom hours.
3. Fix every FAIL before Part B.

## Part B - Finish the missing work
B1. Icons (the cart bug). Replace EVERY Unicode glyph icon (`▱ ⌕ ♙ ♡ ⌖ ↗ ✳ ☰ ✿ ⌂ × − +` used as icons) in `public/landing.html`, `app/page.tsx` card templates and `public/app.js` with an inline SVG sprite: one hidden `<svg>` with `<symbol id="i-bag">`, `i-search`, `i-user`, `i-heart`, `i-pin`, `i-arrow`, `i-spark`, `i-menu`, `i-close`, `i-plus`, `i-minus`, `i-trash`, `i-phone`, `i-paw` etc., used as `<svg class="icon" aria-hidden="true"><use href="#i-bag"/></svg>`. Paths from Lucide (ISC licence; record in `assets/CREDITS.md`). CSS: `.icon{width:1em;height:1em;stroke:currentColor;fill:none;stroke-width:2}`. Cart button: 24 px shopping-bag icon, round badge min 18 px, 12 px bold digits, top-right, hidden at 0, `aria-label="Shopping bag, N items"`, visible at 390 px. After the change, `grep` must find none of those glyphs used as icons.
B2. Images. Write `scripts/check-images.mjs` (HEAD every external image URL in the repo, print OK/dead). Download the live sample photos into `public/samples/*.webp` (650 and 1200 px, with sharp), point `landing.html`, `lib/landing-data.ts`, `prisma/sample-articles.ts`, `prisma/seed.ts` at them, credit sources in `assets/CREDITS.md`. Add a capture-phase `error` listener in `app.js` that replaces a broken `<img>` with a paw placeholder (inline SVG). Card images get `aspect-ratio`. A real pet without a photo shows the paw placeholder.
B3. Admin UI for the APIs that already exist (inside the admin modal in `app.js`, escape with `escapeText`):
   - Products list: Edit (opens the form filled in), Publish/Unpublish, Delete; image field = file picker + preview, uploads to `/api/admin/media` before save, up to 5 images, all 6 species. Remove the "Unsplash URL" field.
   - Article cover = file upload the same way.
   - Orders section: filter by status, order detail (items, address, phone, total, district), buttons for the allowed next status only, tracking number + carrier on Shipped.
   - Delivery section: 25 districts, fee (LKR) and active toggle, Save.
B4. Payment UX. When PayHere keys are missing, the checkout must say clearly "Payments are in test setup - the shop owner has not connected PayHere yet" and log a server warning naming the missing key NAMES. Add to `.env.example`: `PAYHERE_MERCHANT_ID=`, `PAYHERE_MERCHANT_SECRET=`, `PAYHERE_SANDBOX=true`, `SHIPPING_FEE_MINOR=0`, `CRON_SECRET=`. Write `scripts/simulate-payhere-notify.mjs <orderId> [status]` that sends a correctly signed notify (same md5sig formula as `lib/payhere.ts`) to `http://localhost:3000/api/payments/payhere/notify`, so the owner can mark a sandbox order PAID locally (PayHere cannot reach localhost). After returning from PayHere, `app.js` polls `GET /api/orders/:id` (add it if missing, owner only) for up to 30 s and shows Paid / Waiting / Failed.
B5. PWA (Job 7): `public/sw.js` (precache `/offline`, stale-while-revalidate for `/_next/static`, `/media`, `/samples`; network-only for `/api/*`, auth, admin; versioned cache; delete old caches), `app/offline/page.tsx`, register from a small client component in `app/layout.tsx`, `Cache-Control: no-cache` for `sw.js`, `worker-src 'self'` in CSP, manifest `id/scope/lang/shortcuts`, "Install Dodoo" button on `beforeinstallprompt` (iOS hint), `docs/ANDROID.md` (max 20 lines: TWA via Bubblewrap/PWABuilder, `/.well-known/assetlinks.json` from env `ANDROID_SHA256_FINGERPRINTS`, Play Console needs).

## Part C - Real browser check (headless Chrome or the Claude browser tool)
At 390 px and 1280 px, with screenshots saved in `qa/screens/`:
1. Header: cart is a clear bag icon with a badge; count updates when adding a product.
2. 0 broken images on `/`, an article page, shop section (report naturalWidth=0 count).
3. Signed out: add to bag, Checkout asks to sign in; after sign-in the checkout opens with the bag intact.
4. Signed in: checkout form shows the district dropdown and delivery fee; phone `071 906 2507` accepted; total = subtotal + fee.
5. Admin: upload a product with 2 images, edit price, unpublish (gone from shop), republish (back); add a Poya date and a closure and see the care card label change; move a test order PAID, then PROCESSING, then SHIPPED with tracking (use the simulator to mark it paid).
6. DevTools Application: manifest no errors, service worker activated, offline shows `/offline`.

## Part D - Owner step (the only pause): PayHere sandbox keys
Print these steps for the owner, then wait for "keys added":
1. Sign up at https://sandbox.payhere.lk (free test account).
2. Settings > Domains & Credentials (or Integrations): add domain `localhost` (and later the real domain). Copy the Merchant ID and the Merchant Secret shown for that domain.
3. Open `.env` in VS Code and add (do not paste them in chat):
   `PAYHERE_MERCHANT_ID=...`  `PAYHERE_MERCHANT_SECRET=...`  `PAYHERE_SANDBOX=true`  `SHIPPING_FEE_MINOR=0`  `CRON_SECRET=<any long random text>`. Remove the unused `STRIPE_*` lines.
4. Restart `npm run dev`.
Then: create an order, confirm the browser goes to the PayHere sandbox page, pay with a PayHere sandbox test card (from PayHere's own sandbox docs), come back, run `node scripts/simulate-payhere-notify.mjs <orderId> 2`, and confirm the order shows Paid in My orders and in admin. For real notify from PayHere, explain the optional tunnel (`cloudflared tunnel --url http://localhost:3000`, set `APP_URL` to that https URL) but do not require it.

## Final report (short)
1. Part A table (check, result, evidence line).
2. Part B list: file changed + one line what.
3. Part C results with screenshot file names.
4. What the owner must do now (PayHere keys, decide district fees, `git add -A && git commit`).
5. Not done / not tested, with reason (account deletion, Docker app service, real TWA build, `s3` driver).
