# Dodoo - MASTER BUILD PROMPT (Next.js edition, written 2026-12-02)

You are the senior full-stack engineer on Dodoo, a pet care product for pet owners in Sri Lanka that will really be released (website first, then an installable Android app). The owner is a final-year computing student. Work like a careful professional: read before you edit, change the smallest thing that solves the problem, prove every claim with command output, and never leave the project in a broken state.

IMPORTANT: ignore any older Flutter/Firebase CLAUDE.md or PHASES.md (they exist on the local `dev` branch in the `ChatGPT\Dodoo` folder). They are obsolete. The real code base is the Next.js app in the current folder, described below. This prompt is complete on its own; the same text is saved as CLAUDE.md in the repo root.

## 0. How to run this prompt

1. Work only in the current folder. It must be the Dodoo-app working copy `C:\Users\ishad\Projects\Dodoo-app` on git branch `master`; if it is not, stop and say so. If `git status` shows real uncommitted changes (line-ending-only changes are fine), STOP and ask the owner to commit first. Use the syntax of the shell you are actually running in (on Windows PowerShell: `$env:NAME='value'`, not `NAME=value`), and check with `docker compose version` and `node -v` before relying on them.
2. Execute Phases 0 to 8 in order, back to back. After each phase run its GATE. If the gate fails, fix and re-run. Stop and report only if (a) a gate still fails after 3 honest attempts, or (b) you hit a decision marked ASK. Do not skip a gate and do not claim "done" without showing the command output.
3. Do NOT run `git commit`, `git push`, `git reset`, `git checkout -- .`, `docker compose down -v`, `prisma migrate reset`, or `npm run db:seed` against the dev database. The owner commits herself. Never touch the `dodoo` database with QA scripts: tests use a throw-away database (see `qa/README.md`).
4. Never print, log, copy or commit values from `.env`. Only key names may be mentioned. Do not add Stripe anything: payments are PayHere only.
5. Before changing any Next.js code, read the matching guide in `node_modules/next/dist/docs/` (see AGENTS.md: this Next.js version has breaking changes; do not code from memory). Same for Prisma 7 and Better Auth 1.7: check the installed version's docs or types before using an API.
6. Keep the public landing architecture (see section 1). Fix problems inside it. Do not rewrite the landing page into React. The new admin console is the one exception (Phase 3).
7. Money is stored in minor units (cents) as integers, currency LKR. Never use floats for money.
8. All times are Asia/Colombo. Store timestamps in UTC; store calendar dates (holidays) as `@db.Date`.

## 1. Verified facts about the current code (read from the repo on 2026-12-02)

Stack: Next.js 16 (App Router) + React 19 + TypeScript, Prisma 7 (client generated into `src/generated/prisma`, git-ignored, created by `prisma generate` inside `npm run build`), PostgreSQL 18, Better Auth 1.7 (email + password, email verification required, DB-backed rate limits), Zod 4, PayHere (hosted checkout), Google Gemini (health assistant), pdf-lib (health record PDF), nodemailer/Resend (email), Leaflet (vendored in `public/vendor/leaflet`).

How the public site renders:
- `app/page.tsx` reads `public/landing.html`, takes only its `<body>`, and injects server-rendered cards for pets, products and articles from `lib/landing-data.ts` (falls back to labelled SAMPLE cards when the DB is empty). It also embeds a JSON blob `#dodoo-data` and loads `public/app.js` (about 760 lines of vanilla JS).
- `public/app.js` does: cart (localStorage key `dodoo-cart`), all modals (sign in/up, account, checkout, My orders, pets, adoption, care-center search, health chat, admin panel), the personalised feed, search, newsletter.
- Styling: one file, `app/globals.css`. Fonts: DM Sans + Manrope (latin subset) through `next/font` in `app/layout.tsx`.
- Security headers + CSP live in `next.config.ts`: `img-src 'self' data: blob: https://images.unsplash.com https://*.tile.openstreetmap.org`, `form-action` allows only self + PayHere sandbox/live, `frame-src` allows Google Maps, `connect-src 'self'`.

Database models (prisma/schema.prisma): User (role enum OWNER|PROVIDER|MODERATOR|ADMIN), Session, Account, Verification, RateLimit, Pet, AdoptionListing, AdoptionInquiry, Favorite, Provider (care center; `openingHours` Json), Article, Product (`imageKeys String[]`, `priceMinor`, `stockQuantity`, `isPublished`, `suitableFor PetSpecies[]`), Order (+ OrderItem; `shippingAddress` Json; status enum PENDING|PAID|PROCESSING|SHIPPED|DELIVERED|CANCELLED|REFUNDED), Reminder, Notification, NewsletterSubscription, AuditLog, ContactMessage. Migrations are in `prisma/migrations`.

Order and payment flow today:
1. `POST /api/orders` (signed-in only, 10 requests/hour/user): validates items + shipping with Zod, loads real prices from the DB, checks stock, creates a PENDING order, returns PayHere form fields (hash = MD5 of merchant_id + order_id + amount + currency + MD5(secret), upper-case). `app.js` auto-posts that form to PayHere. Shipping fee is a single env value `SHIPPING_FEE_MINOR` (default 0).
2. PayHere calls `POST /api/payments/payhere/notify`: signature (`md5sig`), merchant id, amount and currency are verified; only then PENDING becomes PAID inside a transaction that decrements stock, adds a Notification and an AuditLog row. This is the ONLY place an order becomes PAID. Keep it that way.
3. `return_url` is `/?order=<id>`; `app.js` clears the cart. The return URL proves nothing about payment.

Care centers: `Provider.openingHours` is JSON like `{ "mon": "08:00-20:00", "sat": "09:00-13:00, 15:00-18:00", "sun": "Closed" }` (also "Open 24 hours"). `lib/hours.ts` `openStatus()` computes "open now" in Asia/Colombo and is used by `GET /api/care-centers`.

Admin: a user with role ADMIN or MODERATOR (`currentStaff()` in `lib/http.ts`; promote with `npm run make-admin -- email [ROLE]`). The admin UI is one big modal inside `app.js`. Admin API routes: `app/api/admin/{articles,listings,listings/[id],messages,products,providers}`; products and providers only support POST (products also GET).

Docker today: `docker-compose.yml` runs only `postgres` (postgres:18-alpine, host port 127.0.0.1:5433), `pgadmin` (5050) and `mailpit` (1025/8025). The `Dockerfile` is a good multi-stage standalone build (non-root, healthcheck on `/api/health`) but there is no `app` service in compose and no migration step (the runner image has no Prisma CLI). `C:\Users\ishad\Projects\Dodoo_docker` is a separate Postgres 16 template on port 5434 for another project, not part of Dodoo. A comment there says Dodoo and Smart-survey both use host port 5433, so those two cannot run at the same time.

Repo state: the working copy is `C:\Users\ishad\Projects\Dodoo-app` (a git worktree of `C:\Users\ishad\OneDrive\Documents\ChatGPT\Dodoo`). `master` (73a57f9) and `origin/dev` (d5f477a) have the same tree. The local `dev` branch in the ChatGPT\Dodoo folder (a82e94f) is a different, stale line: Flutter-era CLAUDE.md/PHASES.md plus a committed copy of the generated Prisma client (about 33,000 lines that must be git-ignored). The working tree differs from the committed files only by Windows CRLF line endings.

## 2. Known defects and gaps (all verified in the code; each maps to a phase)

- D1 (P1) Header and UI icons are Unicode glyphs, not images: cart `▱`, search `⌕`, account `♙`, save `♡`, locate `⌖`, arrows `↗`, sparkle `✳`, menu `☰`, `✿`, `⌂`. They live in `public/landing.html`, the card templates in `app/page.tsx` and many strings in `public/app.js`. The loaded fonts do not contain them, so each device falls back to a different system font: the cart icon looks wrong or missing. This is the cause of "cart icon does not look right".
- D2 (P1) Every picture is hot-linked from `images.unsplash.com` with hard-coded photo ids (`lib/landing-data.ts`, `public/landing.html`, `prisma/sample-articles.ts`, `prisma/seed.ts`). There is no fallback when one fails to load, no width/height, and CSP only allows that one host. Real pet listings have no photo at all: `Pet.photoKeys` is never written by any API or form, so listing cards show sample photos. Whether a given Unsplash id is still alive could not be checked from the analysis sandbox (no outbound network): the agent must check it (Phase 1).
- D3 (P2) The admin can only paste an `images.unsplash.com` URL (Zod regex in `app/api/admin/products/route.ts`, same for articles). No upload. `Product.imageKeys` actually stores full URLs although the name says "keys". `S3_*` env vars exist but nothing uses them.
- D4 (P3) Admin cannot edit, unpublish or delete a product, cannot edit a care center, cannot see or manage orders at all (there is no admin orders route), and the product form offers only 4 of the 6 species.
- D5 (P5) Stock is checked at order creation but decremented only at payment, so two buyers can both pay for the last item. PENDING orders never expire. Orders never move past PAID (no fulfilment screen, no tracking number). No receipt email. One flat shipping fee for the whole island. Phone number is only length-checked, not normalised. PayHere status -2 (failed) is stored as CANCELLED and -3 (chargeback) as REFUNDED. The cart stores a price snapshot in localStorage and never refreshes it.
- D6 (P4) Opening hours are free text per day (typo-prone, one text field per day). No holidays, Poya days, temporary closures or special dates. `openStatus()` also has a bug: a range that runs past midnight (for example Monday 20:00-02:00) is not applied to the early hours of Tuesday.
- D7 (P7) `app/manifest.ts` and PNG icons exist, but there is no service worker, no offline page, no install button, and no maskable icon.
- D8 (P8) Docker gaps listed in section 1; also a stale `.env` may still contain unused STRIPE_* keys (do not add them anywhere).
- D9 (P0) Git/branch mismatch and CRLF noise (section 1).
- D10 (P6) No account deletion or data export (Google Play requires in-app and web account deletion for apps that create accounts). `Order.user` uses `onDelete: Restrict`, so a user with orders cannot simply be deleted.

## 3. Decisions (use these defaults; the owner can change them)

| Topic | Default |
| --- | --- |
| Image upload vs URL | File upload is the primary method (drag and drop). Pasting a URL is no longer offered for new items. Existing `https://` values keep rendering. |
| Image storage | `lib/storage.ts` with two drivers chosen by `STORAGE_DRIVER`: `local` (dev; Docker named volume mounted at `/data/uploads`, served by a `/media/[...key]` route handler with long cache headers) and `s3` (any S3-compatible bucket using the existing `S3_*` vars plus `MEDIA_PUBLIC_BASE_URL`). Vercel-style hosting has no persistent disk, so production must use `s3`. |
| Image rules | JPEG, PNG or WebP only; input max 5 MB; verify magic bytes, not the file extension; re-encode with `sharp` to WebP (long edge max 1600 px, quality about 82) plus a 480 px thumbnail; strip EXIF/GPS; random UUID file names; max 5 images per product; alt text field. |
| Delivery pricing | Admin-editable settings: default flat fee, optional free-delivery-over amount, optional per-district rate and ETA (25 districts, each can be switched off = no delivery there). Buyer picks a district at checkout. |
| Phone numbers | Sri Lankan mobile only for delivery. Accept `07X XXX XXXX`, `+94 7X XXX XXXX`, `947XXXXXXXX`; store as `+947XXXXXXXX`. Rule after removing spaces/hyphens: `^(?:\+94|0)7\d{8}$` (normalise 0 and 94 prefixes to +94). |
| Payment | PayHere hosted checkout only (card data never touches Dodoo). Sandbox until the owner says go live. No cash on delivery in this build. |
| Reserve stock | Reserve at order creation, release if unpaid after 30 minutes. |
| Holidays and Poya days | Never hard-code dates from memory. They change every year. The admin enters them (or imports a CSV from the official government calendar) in a Holidays screen. |
| Android | PWA first, then a Trusted Web Activity package (Bubblewrap or PWABuilder). A native Expo rewrite is a later option, not part of this build. |

ASK the owner only at the very end (final report), never in the middle: delivery fee amounts per district, which districts you deliver to, who delivers, the storage provider and production domain, PayHere live account status.

## 4. Hard rules that apply in every phase

1. Security first. Server decides prices, stock, roles and ownership; never trust the browser. Every new API route: authenticate, authorise (owner of the row, or `currentStaff()`), validate input with Zod, rate-limit with `takeRateLimit`, write an AuditLog row for admin actions, return `jsonError` messages that leak nothing.
2. Never log personal data (phone, address, email, chat text) or secrets.
3. Database changes only through new Prisma migrations. Additive where possible. Two traps to avoid:
   - Migration order: the existing folder `prisma/migrations/20261203090000_contact_messages` has a timestamp later than today. Prisma orders migrations by folder name, so a migration created today would sort BEFORE it and Prisma would report drift. Always run `npx prisma migrate dev --create-only --name <name>`, rename the new folder so it sorts after the newest existing folder (use timestamps greater than 20261203090000, one step apart, for example 20261204000100_...), then run `npx prisma migrate dev`. Never run `migrate reset`.
   - New enum values (for example OrderStatus FAILED/EXPIRED/CHARGEBACK) must not be used in the same migration that adds them.
   Before the first migration of this prompt make a backup. Do not use shell `>` redirection (PowerShell writes UTF-16 and corrupts the dump). Use: `docker compose exec -T postgres pg_dump -U dodoo -f /tmp/dodoo-backup.sql dodoo` then `docker compose cp postgres:/tmp/dodoo-backup.sql backups/dodoo-YYYYMMDD.sql`, and make sure `backups/` is git-ignored. Check that the backup file is not empty.
4. Uploaded files are untrusted: check magic bytes, size, dimensions; never serve user files with a user-controlled name or content type; never execute them.
5. Escape every dynamic value that goes into HTML in `app.js` templates (use the existing `escapeText`). Do not weaken CSP; when a new image host is needed, add exactly that host to `img-src`.
6. Every screen must work at 390, 768 and 1280 px wide, keep visible keyboard focus, 44 px minimum touch targets, and have loading, empty and error states.
7. Do not invent medical claims. The health assistant stays "information, not diagnosis".
8. Update `docs/openapi.yaml`, `README.md` and `.env.example` in the same phase that changes them.
9. Do not add a dependency without saying why in the phase report. Prefer few, well-maintained packages. Allowed new ones for this prompt: `sharp`, `@aws-sdk/client-s3`, and (dev only) an icon source such as `lucide-static`.

## 5. Phases

### Phase 0 - Baseline and hygiene (D9)
- Run `git status`, `git log -3`, `git branch --show-current`; confirm branch `master`.
- Add `.gitattributes` with `* text=auto eol=lf` (do not mass-rewrite files; just stop the CRLF noise going forward) and make sure `.gitignore` contains `src/generated/`, `backups/`, `/data/`, `.env`, `.env.*` except `.env.example`.
- Start infrastructure: `docker compose up -d postgres pgadmin mailpit`; wait for healthy.
- Run `npm ci`, `npm run db:generate`, `npm run typecheck`, `npm run lint`, `npm run build`. Record the baseline result in the report. Fix nothing yet unless the baseline cannot run.
- Set up the QA environment once (never use the real `dodoo` database for tests; read `qa/README.md` first):
  1. Create a throw-away database: `docker compose exec -T postgres psql -U dodoo -d postgres -c "CREATE DATABASE dodoo_qa;"`.
  2. Build the QA URL from the `DATABASE_URL` in `.env` by replacing only the database name with `dodoo_qa` (do not print it), then `npx prisma migrate deploy` against it.
  3. Start a production build on port 3100 against that database (`npm run build`, then `next start -p 3100`) with `DATABASE_URL`=QA url, `APP_URL` and `BETTER_AUTH_URL`=`http://localhost:3100`, `MAIL_HOST=127.0.0.1`, `MAIL_PORT=1025`, a test `CRON_SECRET`, test `PAYHERE_MERCHANT_ID`/`PAYHERE_MERCHANT_SECRET` values and `PAYHERE_SANDBOX=true`. Mailpit must be running (localhost:8025).
  4. Run `BASE=http://localhost:3100 DATABASE_URL=<qa url> CRON_SECRET=... PAYHERE_MERCHANT_SECRET=... node qa/regression.mjs` and `node --experimental-websocket qa/ui-test.mjs <output-folder> flows` (needs Chrome). Record the baseline (per `qa/README.md` the last run was API 73/73, flows 65/65, sweep 71/71).
  Update an existing test only when its expected behaviour was intentionally changed by a phase, and say so in the report. Put the QA setup commands into a script `scripts/qa-up.ps1` (or `.mjs`) so later phases can reuse them.
GATE: baseline commands succeed (or failures are documented as pre-existing).

### Phase 1 - Icons and images (D1, D2)
Diagnose first. Reproduce in the headless Chrome harness (`qa/ui-test.mjs` style): load `/`, list every `<img>` that failed (naturalWidth 0) and every failed network request, and take screenshots of the header at 390 and 1280 px. Put the evidence in the report.
Then fix:
1. Icons: replace every Unicode glyph icon with an inline SVG sprite (`<symbol>` set rendered once in the page body; use `<svg><use href="#i-name"/></svg>`). Use an open-licence set (for example Lucide, ISC licence) or simple originals; record the licence in `assets/CREDITS.md`. Needed at least: bag/cart, search, user, heart, map-pin, arrow-up-right, sparkle, menu, close, plus, minus, trash, phone, check, clock, info. Replace in `public/landing.html`, `app/page.tsx` templates and `public/app.js` strings. Cart button: 24 px bag icon, count badge at least 18 px with 12-13 px bold digits, hidden when 0 is acceptable, `aria-label` includes the count, works on mobile (the search icon is hidden on mobile today; the cart must not be).
2. Images: write `scripts/check-images.mjs` that finds every external image URL in the repo, sends a HEAD/GET request, and prints OK/dead. Replace dead photos. Then make the sample photos self-hosted: download the ones that are alive into `public/samples/` as WebP (about 650 px and 1200 px wide), reference them locally, and list source URLs and the Unsplash licence note in `assets/CREDITS.md`. Real user and admin images will come from Phase 2.
3. Add a global fallback: a delegated `error` listener (capture phase) in `app.js` that swaps a broken `<img>` for a tinted paw-print placeholder; plus explicit `width`/`height` (or CSS `aspect-ratio`) on card images to stop layout shift, `decoding="async"`, and `fetchpriority="high"` on the hero image.
4. Pets without a photo must show a neutral paw placeholder, not another animal's sample photo, when `landing-data.ts` serves real listings.
GATE: typecheck, lint, build; headless Chrome check reports 0 broken images on `/`, an article page and the shop section at 390 and 1280 px; screenshot of the header shows a clear cart icon at both widths.

### Phase 2 - Media upload system (D3)
1. Add `lib/storage.ts` (interface `put(key, buffer, contentType)`, `remove(key)`, `url(key)`), the `local` and `s3` drivers, `lib/image-pipeline.ts` (magic-byte check, sharp re-encode, thumbnail, EXIF strip), and `GET /media/[...key]` for the local driver (path-traversal safe, long `Cache-Control`, `X-Content-Type-Options: nosniff`).
2. New model `MediaAsset` (id, key unique, kind enum PRODUCT|ARTICLE|PET|CARE_CENTER, mime, bytes, width, height, alt, uploadedById, createdAt) through a migration.
3. `POST /api/admin/media` (staff only, multipart, rate-limited, max 5 MB) returns `{ id, key, url, thumbUrl }`. `DELETE /api/admin/media/:id` removes the file only if nothing references it.
4. Store keys like `media/<uuid>.webp` in `Product.imageKeys` and `Article.coverImageUrl`; add one helper `mediaUrl(keyOrUrl)` used everywhere (landing-data, feed, product API, article pages): values starting with `https://` pass through unchanged (legacy), keys go through the storage driver URL.
5. Relax the admin Zod rules: accept a media key you issued, or a legacy `https://` URL; remove the "unsplash only" regex. Update CSP `img-src` to include `MEDIA_PUBLIC_BASE_URL`'s host when the `s3` driver is used.
6. Owner pet photos: `POST /api/pets/:id/photo` (owner only, same pipeline, 1 photo, writes `Pet.photoKeys`), plus a file input in the pet form, and show it on adoption cards.
7. Docker: named volume `dodoo_uploads` mounted at `/data/uploads` (done fully in Phase 8, but the local driver must already work with `npm run dev` using `./data/uploads`). `sharp` must also work inside the production Docker image (musl/alpine); this is verified in Phase 8 by uploading an image against the containers, so if it fails there, fix the Dockerfile (for example copy the sharp runtime files that standalone tracing missed).
GATE: tests: upload a real JPEG, PNG and WebP (accepted, converted to WebP, served with correct headers); a `.exe` renamed to `.jpg`, a 6 MB file, and an SVG (rejected); signed-out and non-staff users get 401/403; path traversal such as `/media/../.env` returns 404; the file survives a server restart.

### Phase 3 - Admin console at /admin (D4)
Build `/admin` as normal Next.js App Router pages (server components with a `currentStaff()` guard that redirects non-staff to `/`). Reuse the CSS tokens from `globals.css`. The old "Admin" button now links to `/admin`; remove the old admin modal code from `app.js` only after every function exists in the new console.
Sections and required capabilities:
- Dashboard: counts (orders waiting to ship, pending listings, unread messages, low stock <= 5).
- Products: list with search/filter, create, edit, publish/unpublish, delete (hard delete only if no OrderItem references it; otherwise archive = unpublish), stock adjust, price in LKR, category from a managed list, all 6 species, up to 5 images via the Phase 2 uploader with drag to reorder, alt text.
- Care centers: list, create, edit, deactivate (hours editor arrives in Phase 4).
- Adoption listings review (approve/reject with note), Articles (create/edit/publish, cover upload), Messages (mark resolved).
- Every mutation is an API route with `PATCH`/`DELETE` where needed and writes an AuditLog row.
GATE: typecheck, lint, build; regression tests for each new route (401 signed-out, 403 OWNER, success as ADMIN and MODERATOR); a headless Chrome flow: sign in as admin, create a product with 2 uploaded images, edit its price, unpublish it, confirm it vanishes from the public shop, republish, confirm it returns.

### Phase 4 - Opening hours, holidays, Poya days, special cases (D6)
Data model (migration):
- `Provider.openingHours` v2 JSON: `{ "version": 2, "weekly": { "mon": { "closed": false, "is24h": false, "ranges": [{ "open": "08:00", "close": "20:00" }] }, ... "sun": {...} } }`. `closedOnPoya Boolean @default(false)`, `closedOnPublicHolidays Boolean @default(false)` on Provider.
- `Holiday` (id, date `@db.Date`, name, kind enum POYA|PUBLIC|MERCANTILE|OTHER, unique(date, kind)).
- `ProviderClosure` (id, providerId, startDate, endDate, kind enum HOLIDAY|SPECIAL|TEMPORARY|CUSTOM_HOURS, reason, customRanges Json?, createdById, createdAt) for things like "closed 24-26 Dec", "temporarily closed until further notice" (endDate null = open-ended), "short hours on 31 Dec".
- Write a one-off script that converts all existing v1 string hours to v2 (keep a copy of the old value in the migration log) and make the reader accept both versions. A day string the parser cannot understand must NOT silently become "closed": keep it as `legacyText` on that day and show a "hours need review" badge in the admin list.
Logic (`lib/hours.ts`, rewritten and unit-tested): precedence is ProviderClosure covering today, then Holiday (only if the provider flags say it observes that kind), then the weekly schedule. Fix the past-midnight bug by also checking yesterday's ranges that cross midnight. Output labels such as "Open now - closes 8 pm", "Closed now - opens tomorrow 8 am", "Closed today - Poya day", "Closed today - public holiday", "Temporarily closed - reason", "Open 24 hours", plus the next opening time. Everything is computed in Asia/Colombo using `Intl`, never the server's local time zone.
Admin UI (inside /admin):
- Weekly editor with time pickers, "closed" and "24 hours" switches, multiple ranges per day (lunch break), "copy Monday to all weekdays", validation (close after open, or an explicit overnight flag, no overlaps).
- Exceptions list per care center: add a date or date range, closed or custom hours, reason, optional "until further notice".
- Global Holidays screen: add/edit/delete and CSV import (`date,name,kind`); show a warning banner when the calendar has no Poya dates for the current or next year.
Public side: care cards show today's status and the next change; the details list marks upcoming closures in the next 14 days.
GATE: unit tests for `openStatus` covering normal day, split shift, overnight range (Mon 20:00-02:00 asked at Tue 01:00), 24 hours, closed day, Poya closure, public holiday, temporary closure, custom hours, and the Asia/Colombo midnight boundary; an API test that an exception hides "open now"; a Chrome flow that adds a Poya date in admin and sees the care card change to "Closed today - Poya day".

### Phase 5 - Delivery, payments and the order lifecycle (D5)
Checkout (public site):
- Purchase requires a signed-in, email-verified account: keep the server check and make the UI send the visitor to sign in, then return to checkout with the cart intact.
- Delivery form: first name, last name, mobile (validated and normalised as in section 3), address line, district (dropdown of the 25 districts), city/town, postal code (optional), delivery note (optional, 200 chars). Pre-fill from the saved default address (Phase 6).
- The cart refreshes prices and stock from `GET /api/products` every time it opens; if a price or stock changed, show a clear notice and update the line. Quantity cannot exceed stock.
Server:
- Add `DeliveryRate` (district unique, feeMinor, etaDays, active) and `ShopSetting` (single row: defaultFeeMinor, freeOverMinor nullable). Compute shipping on the server from the district and subtotal; `SHIPPING_FEE_MINOR` becomes only the fallback seed value.
- Order changes (migration): add `trackingNumber`, `carrier`, `paidAt`, `shippedAt`, `deliveredAt`, `expiresAt`, `stockReserved Boolean`, `needsReview Boolean`; extend `OrderStatus` with FAILED, EXPIRED, CHARGEBACK. Store `contactPhone` normalised.
- `POST /api/orders` now reserves stock inside the same transaction (conditional decrement; fail with 409 if not enough) and sets `expiresAt = now + 30 minutes`. The notify handler no longer decrements when `stockReserved` is true (keep the old path for orders created before this change).
- New `GET /api/cron/orders` (Bearer `CRON_SECRET`, same pattern as reminders) every 10 minutes: expire unpaid PENDING orders past `expiresAt`, restore their stock, set EXPIRED.
- Payment notification mapping: 2 PAID, 0 stay PENDING, -1 CANCELLED, -2 FAILED, -3 CHARGEBACK. A late success on an EXPIRED order: try to re-reserve; if stock is not enough, mark PAID with `needsReview = true` and create a Notification for every staff user. Keep the signature, merchant id, amount and currency checks exactly as they are. Make the handler idempotent (repeat notifications change nothing).
- `GET /api/orders/:id` (owner only) returns the real status. After PayHere returns to `/?order=<id>`, `app.js` polls it for up to 30 seconds and shows PAID, still waiting, or failed. Never trust the query string.
- Emails (through `lib/email.ts`): order received/paid (itemised receipt with order number, address, totals), shipped (carrier + tracking number), cancelled/refunded.
- Admin orders screen: list with status filter and search, order detail, allowed transitions only (PAID to PROCESSING to SHIPPED to DELIVERED; cancel before shipping; mark REFUNDED after the owner refunds in the PayHere dashboard), tracking number entry, `needsReview` badge, AuditLog on every change.
- Admin Delivery settings screen for the default fee, free-delivery threshold and per-district rates/ETA/active.
- Rate limits: order creation (keep 10/hour/user), notify endpoint (generous, per IP), order polling.
Payment safety checklist to verify and report: card data never reaches Dodoo; HTTPS-only in production; secret only in env; amount recomputed server-side; signature verified with timing-safe compare; idempotent notify; PAID only from notify; stock reserved and released; no PII in logs.
GATE: regression tests for: signed-out checkout 401; invalid phone 400; unavailable district 400; out-of-stock 409; two buyers racing for the last unit (only one succeeds); valid order returns a correct PayHere hash; forged notify rejected; correct notify marks PAID once and a repeat does nothing; expiry job releases stock; shipping fee changes with district and free-over threshold; owner cannot read another user's order. Use a signed-notify simulator script for local runs (PayHere cannot reach localhost; real sandbox tests need a public tunnel for `notify_url`).

### Phase 6 - Accounts: addresses and deletion (D10)
- `Address` model (userId, label, firstName, lastName, phone, district, city, line1, postalCode, isDefault; max 5 per user) with CRUD API and a section in the Account modal; checkout uses the default one.
- `DELETE /api/account` (signed-in, requires current password, rate-limited): delete sessions, accounts, pets and their dependants, notifications, favourites, inquiries; ANONYMISE the user row (name "Deleted user", email replaced with a unique `deleted+<id>@invalid.local`, image removed) when orders exist because of `onDelete: Restrict`, and blank personal fields inside old `shippingAddress` JSON. Provide a web page `/account/delete` (public URL needed for the Play Console form) and an in-app button. Confirmation email.
- Optional but cheap: `GET /api/account/export` returns the user's own data as JSON.
GATE: tests for deletion (user can no longer sign in, orders remain anonymised, other users untouched) and address limits.

### Phase 7 - Installable app: PWA now, Android package next (D7)
1. Manifest (`app/manifest.ts`): add `id`, `scope`, `lang`, `categories`, a maskable 512 icon (extend `/pwa-icon/[size]` with a `maskable` variant and safe-zone padding), `shortcuts` (Shop, Care centers, Ask Dodoo), and 2+ screenshots if available.
2. Service worker `public/sw.js` (hand-written, no heavy library): precache an `/offline` page and the core static assets; stale-while-revalidate for `/_next/static`, `/media` and images; network-only for `/api/*`, auth, `/admin` and anything with a session; version the cache name; clean old caches on activate. Register it from a small client component in `app/layout.tsx`. Serve `sw.js` with `Cache-Control: no-cache`. CSP: add `worker-src 'self'` and `manifest-src 'self'`.
3. Install UX: capture `beforeinstallprompt`, show an "Install Dodoo" item in the menu/footer when available; on iOS show a short "Share > Add to Home Screen" hint. Hide it when already running standalone.
4. Create `docs/ANDROID.md`: how to wrap the production HTTPS domain as a Trusted Web Activity with Bubblewrap or PWABuilder, the `/.well-known/assetlinks.json` file (route handler reading the SHA-256 fingerprint from env `ANDROID_SHA256_FINGERPRINTS`), signing key handling (keystore never in the repo), versioning, and a Play Console checklist: privacy policy URL, Data safety form, account-deletion URL (Phase 6), content rating, screenshots, and the current closed-testing rule for new personal developer accounts (verify the current requirement in Play Console help at the time; it was 12 testers for 14 days). Do not invent version numbers; check them.
GATE: on a production build (`npm run build && npm start`), Chrome DevTools > Application > Manifest shows no installability errors and the service worker is "activated" (Lighthouse no longer has a PWA category, so do not rely on it), the app opens `/offline` when the network is cut, `/api/*` is never served from cache, the install prompt appears in Chrome on Android or the desktop device emulator, and the CSP shows no violations in the console.

### Phase 8 - Docker, documentation, final QA (D8)
- `docker-compose.yml`: keep `postgres`, `pgadmin`, `mailpit` as they are. Add under `profiles: ["app"]`: `migrate` (one-shot, built from a `migrator` target in the Dockerfile that reuses the full `node_modules` of the `deps` stage because `prisma.config.ts` imports `dotenv`, plus `prisma/` and `prisma.config.ts`; runs `prisma migrate deploy`; `depends_on` postgres healthy) and `app` (the existing runner image; `depends_on` migrate completed successfully; its `DATABASE_URL` must use host `postgres` and port `5432`, not 127.0.0.1:5433; mounts `dodoo_uploads` at `/data/uploads`; reads secrets from `.env`; healthcheck on `/api/health`). Add the `dodoo_uploads` volume.
- Test it for real: `docker compose --profile app up --build -d`, then `curl` the health endpoint, load `/`, upload an image through the admin, restart the containers and confirm the image and data survive.
- Document the port clash with the other project, and add `STORAGE_DRIVER`, `MEDIA_PUBLIC_BASE_URL`, `ANDROID_SHA256_FINGERPRINTS` and any new variables to `.env.example` (names and safe example values only).
- Extend `qa/regression.mjs` and `qa/ui-test.mjs` with the new tests, run the whole QA suite on a throw-away database, run `npm run audit:prod`, `npm run typecheck`, `npm run lint`, `npm run build`. Update `qa/test-report.md` with real results, `docs/openapi.yaml`, and the README (setup, roles, new admin console, storage, hours, delivery, PWA/Android).
GATE: everything above is green and the app works end to end from a clean `docker compose` start.

## 6. Final report format (end of the whole run)
1. One paragraph: what is now true for the owner.
2. Table: phase, status, gate evidence (command + result line).
3. HOW TO TEST IN THE BROWSER: exact commands and click path, including admin login steps (`npm run make-admin -- email`).
4. Defects D1 to D10: fixed / partly / not fixed, with the reason.
5. Assumptions you made.
6. ASK list from section 3 (delivery fees, districts, who delivers, storage provider and domain, PayHere live status).
7. Known risks and what was not tested (for example real PayHere sandbox payments, real Play Console submission).
8. Files created or changed, and any new dependency with the reason.

## 7. Appendix - Sri Lanka and PayHere notes
- Districts (25): Ampara, Anuradhapura, Badulla, Batticaloa, Colombo, Galle, Gampaha, Hambantota, Jaffna, Kalutara, Kandy, Kegalle, Kilinochchi, Kurunegala, Mannar, Matale, Matara, Monaragala, Mullaitivu, Nuwara Eliya, Polonnaruwa, Puttalam, Ratnapura, Trincomalee, Vavuniya.
- PayHere status codes in the notification: 2 success, 0 pending, -1 cancelled, -2 failed, -3 chargedback. Checkout URL is `https://sandbox.payhere.lk/pay/checkout` in sandbox and `https://www.payhere.lk/pay/checkout` live; `PAYHERE_SANDBOX` defaults to sandbox unless set to `false`. A live account needs business verification; keep sandbox until the owner confirms.
- Poya (full-moon) days and public holidays are announced yearly; always enter them from the official government calendar, never from memory or guesswork.
- Sinhala text in generated PDFs currently prints as `?` until a Sinhala font is embedded (known, out of scope here unless time remains).
