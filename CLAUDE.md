# Dodoo - FAST BUILD PROMPT (Next.js, 2026-12-02)

You are the senior full-stack engineer on Dodoo (pet care product for Sri Lanka, Next.js app). Goal: finish the 7 jobs below FAST and correctly, with the smallest changes that work. Ignore any old Flutter/Firebase CLAUDE.md or PHASES.md (they exist only on the local `dev` branch of the ChatGPT\Dodoo folder). This prompt is complete on its own.

## Rules (read once, follow always)
1. Work only in `C:\Users\ishad\Projects\Dodoo-app`, branch `master`. If `git status` shows real uncommitted changes (line-ending-only changes are fine), stop and ask the owner to commit. Use the syntax of the shell you are in (PowerShell: `$env:NAME='value'`).
2. Never run `git commit`, `git push`, `git reset`, `docker compose down -v`, `prisma migrate reset` or `npm run db:seed`. Never print or copy values from `.env` (key names only). Payments are PayHere only, no Stripe.
3. Before writing Next.js code, check the matching guide in `node_modules/next/dist/docs/` (AGENTS.md: this Next.js has breaking changes). Check Prisma 7 / Better Auth types before using an API.
4. Keep the architecture: `app/page.tsx` + `public/landing.html` + `public/app.js` (vanilla JS) + `app/globals.css`. Do NOT rewrite into React and do NOT build a new admin app: extend the existing admin modal in `app.js`.
5. Money = integer minor units, LKR. Times = Asia/Colombo. The server decides prices, stock, roles. New API routes: authenticate, authorise (`currentStaff()` for admin), validate with Zod, rate-limit with `takeRateLimit`, AuditLog admin actions. Escape HTML in `app.js` with `escapeText`.
6. DB changes only through Prisma migrations, and ALL schema changes of this prompt go into ONE migration (Job 2). Trap: the existing folder `prisma/migrations/20261203090000_contact_messages` is dated later than today, so a migration created today would sort before it and Prisma reports drift. Use `npx prisma migrate dev --create-only --name fast_build`, rename the new folder to `20261204000100_fast_build`, then `npx prisma migrate dev`. Never reset. Back up first (PowerShell `>` corrupts dumps, so do not use it): `docker compose exec -T postgres pg_dump -U dodoo -f /tmp/b.sql dodoo` then `docker compose cp postgres:/tmp/b.sql backups/dodoo-backup.sql`; make sure `backups/` and `/data/` are in `.gitignore`.
7. Run the jobs in order without stopping. After each job: `npm run typecheck && npm run lint && npm run build`; fix failures and continue. Stop only if the same failure survives 3 honest attempts. Show real command output; never say "done" without it.
8. Speed rules: one pass per job, small targeted edits, no refactors, no new test infrastructure. Do NOT set up the full QA suite. The only tests to add are the ones named in the jobs, run with the quickest method (a small `tsx` script or `curl`). Start Docker services with `docker compose up -d postgres mailpit` if they are not running.

## Facts you need (verified from the code)
- Stack: Next.js 16, React 19, TypeScript, Prisma 7 (client in `src/generated/prisma`, git-ignored), PostgreSQL 18 in Docker (host port 5433), Better Auth, Zod 4, PayHere, Gemini, pdf-lib.
- `app/page.tsx` renders the `<body>` of `public/landing.html` and injects cards from `lib/landing-data.ts`; `public/app.js` has the cart (localStorage `dodoo-cart`), all modals, checkout, admin modal. CSP is in `next.config.ts` (`img-src` allows only self, data:, blob:, images.unsplash.com, OSM tiles).
- Orders: `POST /api/orders` (signed-in only; server prices; PENDING order; PayHere form fields). `POST /api/payments/payhere/notify` verifies md5sig, merchant id, amount, currency, then PENDING becomes PAID and stock is decremented. Never change those checks; PAID only comes from notify. Shipping is one env value `SHIPPING_FEE_MINOR`.
- Admin = role ADMIN or MODERATOR (`currentStaff()` in `lib/http.ts`; `npm run make-admin -- email`). Admin routes in `app/api/admin/*` (products and providers: POST only; no orders route).
- Care center hours: `Provider.openingHours` JSON like `{"mon":"08:00-20:00","sat":"09:00-13:00, 15:00-18:00","sun":"Closed"}` (also "Open 24 hours"); `lib/hours.ts` `openStatus()` is used by `GET /api/care-centers`.
- Product images: `Product.imageKeys` holds full https URLs; admin API accepts only `images.unsplash.com` URLs. Pets have `photoKeys` but nothing ever writes it.

## Job 1 - Cart icon and images (the visible bugs)
Cause of the cart bug: the icons are Unicode characters (cart `▱`, search `⌕`, account `♙`, heart `♡`, locate `⌖`, arrows `↗`, sparkle `✳`, menu `☰`, `✿`, `⌂`) in `public/landing.html`, `app/page.tsx` templates and `public/app.js` strings; the loaded fonts lack them, so every device shows a different fallback glyph.
1. Replace all of them with an inline SVG sprite (`<symbol>` set once in the body, `<svg><use href="#i-name"/></svg>`). Use Lucide (ISC licence, note it in `assets/CREDITS.md`) or simple originals. Cart: 24 px bag icon, count badge at least 18 px, visible on mobile, `aria-label` includes the count.
2. Images: write `scripts/check-images.mjs` that HEAD-checks every `images.unsplash.com` URL in the repo (`lib/landing-data.ts`, `public/landing.html`, `prisma/sample-articles.ts`, `prisma/seed.ts`) and prints dead ones. Replace dead ones. Install `sharp` (`npm i sharp`) and download the live sample photos into `public/samples/` as WebP (about 650 and 1200 px), reference them locally, list sources in `assets/CREDITS.md`.
3. Add a delegated capture-phase `error` listener in `app.js` that swaps any broken `<img>` for a paw-print placeholder; add width/height or `aspect-ratio` to card images. A real pet listing with no photo must show the paw placeholder, not another animal's sample photo.
GATE: build passes; one headless-Chrome or manual check at 390 and 1280 px shows a clear cart icon and 0 broken images on `/`.

## Job 2 - ONE migration for everything (rule 6)
- `Provider`: `closedOnPoya Boolean @default(false)`, `closedOnPublicHolidays Boolean @default(false)`.
- `Order`: `trackingNumber String?`, `carrier String?`, `expiresAt DateTime?`, `stockReserved Boolean @default(false)`.
- `DeliveryRate` (id, `district` unique, `feeMinor Int?` where null means use `SHIPPING_FEE_MINOR`, `active Boolean @default(true)`). Seed the 25 districts inside the migration SQL (Ampara, Anuradhapura, Badulla, Batticaloa, Colombo, Galle, Gampaha, Hambantota, Jaffna, Kalutara, Kandy, Kegalle, Kilinochchi, Kurunegala, Mannar, Matale, Matara, Monaragala, Mullaitivu, Nuwara Eliya, Polonnaruwa, Puttalam, Ratnapura, Trincomalee, Vavuniya), all active.
- `Holiday` (id, `date @db.Date`, name, `kind String` = POYA | PUBLIC | OTHER, unique(date, kind)). Use String, not an enum.
- `ProviderClosure` (id, providerId with cascade delete, `startDate @db.Date`, `endDate @db.Date?` where null means until further notice, reason, `customHours String?`, createdAt).
Then `npm run db:generate`. GATE: migration applies cleanly on the dev DB; build passes.

## Job 3 - Admin image upload (replaces the Unsplash-URL field)
Reason: URLs break when the source photo disappears and only one host is allowed; upload is the standard approach.
1. `lib/storage.ts`: driver chosen by `STORAGE_DRIVER` (default `local`, files in `./data/uploads`; `s3` = thin driver using `@aws-sdk/client-s3` and the existing `S3_*` vars plus `MEDIA_PUBLIC_BASE_URL`; the `s3` driver cannot be tested without credentials, say so). `lib/image-pipeline.ts` with sharp: accept JPEG, PNG, WebP only by checking magic bytes, max 5 MB, re-encode to WebP (long edge 1600, quality about 82), strip EXIF, random UUID names.
2. `GET /media/[...key]` serves local files (path-traversal safe, long Cache-Control, `X-Content-Type-Options: nosniff`).
3. `POST /api/admin/media` (staff only, rate-limited, multipart) returns `{ key, url }`. In the admin product and article forms replace the URL input with a file picker plus preview and upload before saving; store `media/<uuid>.webp` in `Product.imageKeys` / `Article.coverImageUrl`. One helper `mediaUrl(keyOrUrl)` used by `landing-data.ts`, the feed, the products API and article pages; old `https://` values keep working. Relax the Zod rules to accept a media key or an https URL.
4. Pet photos: `POST /api/pets/:id/photo` (owner only, same pipeline, writes `Pet.photoKeys`) and a file input in the pet form; show it on adoption cards.
GATE (quick `curl`/script): JPEG, PNG, WebP accepted; a `.exe` renamed `.jpg`, a 6 MB file and an SVG rejected; non-staff get 401/403; `/media/../.env` returns 404; a product created with an uploaded image shows it in the shop.

## Job 4 - Checkout: delivery, phone, stock
1. Login-only purchase already works (server 401). Keep it; make sure after sign-in the visitor returns to checkout with the cart intact.
2. Checkout form: first name, last name, mobile, address line, district (dropdown from `DeliveryRate` where active), city/town, optional postal code. Mobile rule after removing spaces and hyphens: `^(?:\+94|0)7\d{8}$`, stored as `+947XXXXXXXX`; reject others with a clear message. Validate again on the server with Zod.
3. Server: shipping fee = the district's `feeMinor`, or `SHIPPING_FEE_MINOR` when null; inactive or unknown district gives 400. Return the fee in the order response and show subtotal, delivery and total in the cart/checkout before paying.
4. Stock oversell fix: in `POST /api/orders` reserve stock in the same transaction with a conditional decrement (409 if not enough), set `stockReserved = true` and `expiresAt = now + 30 minutes`. In notify: do not decrement again when `stockReserved` is true (keep the old path for older orders). Add `GET /api/cron/orders` (Bearer `CRON_SECRET`, same pattern as `/api/cron/reminders`): cancel unpaid PENDING orders past `expiresAt` and give the stock back. Late payment on a cancelled order: mark PAID, keep it visible in admin orders (do not lose the money).
5. Cart: when it opens, refresh prices and stock from `GET /api/products`, tell the user if something changed, never allow more than stock.
6. Send one email through `lib/email.ts` when an order becomes PAID (order number, items, address, total).
GATE (script or curl): signed-out checkout 401; bad phone 400; inactive district 400; fee changes with district; last unit cannot be bought twice; forged notify rejected; valid signed notify marks PAID once and a repeat changes nothing; expiry endpoint restores stock. PayHere cannot reach localhost, so use a small signed-notify simulator script (same md5sig formula as `lib/payhere.ts`).

## Job 5 - Opening hours, Poya days, holidays, special cases
Keep the existing text format (no data conversion). The admin gets structured inputs that save into the same format.
1. Admin care-center form: per day a "closed" checkbox, a "24 hours" checkbox and one or two time ranges (time pickers); serialise to `"08:00-20:00"`, `"09:00-13:00, 15:00-18:00"`, `"Closed"`, `"Open 24 hours"`; validate close after open (or an explicit overnight range). Add "copy Monday to all weekdays". Checkboxes "Closed on Poya days" and "Closed on public holidays". Add `PATCH` for providers (edit) and an Edit button.
2. Admin "Holidays" section: list, add, delete dates with a kind (POYA, PUBLIC, OTHER) and a name. Never hard-code or guess dates: they change every year; the admin enters them from the official government calendar. Show a warning when no POYA date exists for the current or next year.
3. Admin per-center "Closures": add a date range (or "until further notice") with a reason and optional custom hours (for example "closed 24-26 Dec", "temporarily closed", "short hours 31 Dec"), list and delete.
4. `lib/hours.ts`: precedence = a `ProviderClosure` covering today, then a `Holiday` of a kind the provider observes, then the weekly text. Fix the past-midnight bug (a Monday 20:00-02:00 range must also count for early Tuesday). New labels: "Closed today - Poya day", "Closed today - public holiday", "Temporarily closed - <reason>" in addition to the existing ones. Everything in Asia/Colombo via `Intl`. `GET /api/care-centers` loads the needed holidays and closures once per request (no query per provider).
GATE: a small `tsx` test of `openStatus` covering normal day, split shift, overnight at Tue 01:00, 24 hours, closed day, Poya, public holiday, closure and custom hours.

## Job 6 - Admin: edit products, manage orders
1. Products: `PATCH /api/admin/products/:id` (name, description, category, price, stock, images, species, publish/unpublish) and `DELETE` (hard delete only if no OrderItem references it, otherwise just unpublish). Show all 6 species in the form. Add an Edit/Unpublish/Delete list in the admin modal.
2. Orders: `GET /api/admin/orders` (status filter, newest first, items and shipping address) and `PATCH /api/admin/orders/:id` (allowed moves only: PAID to PROCESSING to SHIPPED to DELIVERED; cancel before shipping; REFUNDED after the owner refunds in the PayHere dashboard; tracking number and carrier on SHIPPED, plus an email to the customer). Add an "Orders" section to the admin modal. AuditLog every change.
3. Admin "Delivery" section: edit fee and active flag for each of the 25 districts.
GATE: 401 signed-out, 403 for a normal OWNER, success for ADMIN; create, edit, unpublish a product and see the shop update; move an order through the states.

## Job 7 - Installable app (PWA)
1. `app/manifest.ts`: add `id`, `scope`, `lang`, and `shortcuts` (Shop, Care centers).
2. `public/sw.js` (hand-written): precache an `/offline` page, stale-while-revalidate for `/_next/static`, `/media` and images, network-only for `/api/*`, auth and admin; versioned cache name; delete old caches on activate. Register it from a small client component in `app/layout.tsx`; serve `sw.js` with `Cache-Control: no-cache`; add `worker-src 'self'` to the CSP.
3. An "Install Dodoo" button that appears when `beforeinstallprompt` fires; on iOS a short "Share > Add to Home Screen" hint; hidden when already installed.
4. `docs/ANDROID.md`, 20 lines max: package the production HTTPS site as a Trusted Web Activity with Bubblewrap or PWABuilder, `assetlinks.json` served from `/.well-known/assetlinks.json` (SHA-256 from env `ANDROID_SHA256_FINGERPRINTS`), keystore never in the repo, and what Google Play still needs before release (privacy policy URL, Data safety form, account deletion, closed-testing rule: verify the current one in Play Console help).
GATE: on `npm run build && npm start`, Chrome DevTools > Application > Manifest shows no installability errors and the service worker is activated; going offline shows `/offline`; `/api/*` is never cached.

## Finish
Run `npm run typecheck && npm run lint && npm run build` one last time. Add `STORAGE_DRIVER`, `MEDIA_PUBLIC_BASE_URL`, `ANDROID_SHA256_FINGERPRINTS` to `.env.example` (names and safe examples only) and add 10 lines to the README for upload, delivery, hours and PWA. Final report, short:
1. Table: job, status, gate evidence (command + result line).
2. HOW TO TEST IN THE BROWSER: exact click path (admin login: `npm run make-admin -- email`).
3. What was NOT done on purpose (for later): account deletion (Google Play needs it), `app` service in Docker Compose, a full separate /admin console, Android TWA packaging, full QA suite run, cash on delivery.
4. Things the owner must decide: delivery fee per district, which districts are served, who delivers, production domain and image storage provider, PayHere live account status.
5. Anything untested (real PayHere sandbox payment, `s3` driver) and any new dependency with the reason.
