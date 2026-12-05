# Dodoo · pet care, made a little easier

Dodoo is an app-ready pet-care MVP: a responsive public website, secure account foundation, PostgreSQL data model, and REST-style backend routes that a future Expo mobile app can consume. The original visual site is served through Next.js from `public/landing.html`, with app-wide styling in `app/globals.css`.

## Technology choices

| Area | Choice | Why |
| --- | --- | --- |
| Web app and API | Next.js 16 App Router, React 19, TypeScript | One deployable web app with server-rendered pages and API routes. |
| Database | PostgreSQL 18 | Reliable relational storage for owners, pets, listings, orders, and audit history. |
| Database administration | pgAdmin 4, in a local Docker Compose service | Visual PostgreSQL administration at `http://localhost:5050`. |
| Data access and migrations | Prisma ORM 7.10 | Typed queries, reviewed schema, and repeatable migrations. |
| Authentication | Better Auth 1.7 | Email/password accounts, verified email, password recovery, and HTTP-only session cookies. |
| Validation | Zod 4 | Server-side validation for user-controlled API inputs. |
| Email | Mailpit locally; Resend or SMTP for production | Test verification and newsletter confirmation without sending real mail in development. |
| Hosting path | Vercel + managed PostgreSQL, or Docker on a Node host | Keep the web app and PostgreSQL deployable separately. |
| Mobile path | Expo / React Native consuming the API | Reuse accounts and domain data when the mobile client is added. |

These are stable release lines as of December 2026. Prisma 8 is still a release candidate, so this project intentionally stays on the supported Prisma 7 line.

## Architecture

GitHub renders the diagrams below. Solid lines are calls the app makes; the free-hosting setup is described in `docs/DEPLOY-FREE.md`.

```mermaid
flowchart LR
  visitor["Visitor's browser<br/>(later: Expo mobile app)"]
  admin["Staff<br/>/admin pages"]

  subgraph host["Render (Docker web service) behind Cloudflare"]
    app["Next.js 16 app<br/>pages: app/page.tsx + public/landing.html + public/app.js<br/>admin: app/admin/*<br/>REST API: app/api/*<br/>photos: /media/*"]
    auth["Better Auth<br/>sessions, verified email,<br/>roles OWNER / MODERATOR / ADMIN"]
    ai["Health assistant<br/>red-flag triage first,<br/>then AI, then built-in replies"]
  end

  db[("PostgreSQL<br/>Neon in production, Docker locally<br/>via Prisma 7")]
  store[("Photo storage<br/>Supabase S3 in production,<br/>./data/uploads locally")]
  groq["Groq<br/>(first choice)"]
  gemini["Google Gemini<br/>(fallback)"]
  payhere["PayHere<br/>card checkout"]
  mail["Email<br/>Resend with your own domain,<br/>or Google Apps Script relay to Gmail,<br/>or SMTP (Mailpit / Gmail locally)"]
  gh["GitHub<br/>code + hourly Actions cron"]

  visitor --> app
  admin --> app
  app --- auth
  app --- ai
  app --> db
  app --> store
  ai --> groq
  ai -.-> gemini
  app --> payhere
  payhere -- "signed notification<br/>/api/payments/payhere/notify" --> app
  app --> mail
  gh -- "push: auto deploy" --> host
  gh -- "Bearer CRON_SECRET<br/>/api/cron/reminders, /api/cron/orders" --> app
```

How an order is paid (the server decides prices, stock and roles; the browser is never trusted):

```mermaid
sequenceDiagram
  actor U as Customer (signed in)
  participant A as Dodoo API
  participant D as PostgreSQL
  participant P as PayHere
  participant M as Email

  U->>A: POST /api/orders (product ids, quantities, address)
  A->>A: validate (Zod), phone, district and stock, price comes from the database
  A->>D: create order as PENDING
  A-->>U: PayHere form fields + signature
  U->>P: pays on the PayHere page
  P->>A: POST /api/payments/payhere/notify (md5sig, merchant id, amount, currency)
  A->>A: verify every field, a forged signature or wrong amount gives 400
  A->>D: PENDING becomes PAID once, stock taken once
  A->>M: order confirmed email
  Note over A,D: staff then move PAID to PROCESSING to SHIPPED to DELIVERED in /admin/orders (customer is emailed)
```

## Local setup on Windows

Install Docker Desktop, Node.js 24.11 or newer, and Git. Start Docker Desktop before running Docker commands. The project files live in the Dodoo workspace folder.

1. Copy `.env.example` to `.env`. The checked-in example contains local-only defaults; never reuse them for a public deployment.
2. Start PostgreSQL, pgAdmin, and the local email inbox:

   ```powershell
   docker compose up -d postgres pgadmin mailpit
   ```

3. Install packages and create the first migration:

   ```powershell
   npm install
   npm run db:migrate -- --name init
   npm run dev:https
   ```

   Start the app with **`npm run dev:https`** (not plain `npm run dev`). It needs the mkcert certificate in `certs/`, see `docs/DEPLOY-HTTPS.md`.

4. Open the app at **`https://dodoo.local:3000`** (the address in `APP_URL`), pgAdmin at `http://localhost:5050`, and the test email inbox at `http://localhost:8025`.

Local pgAdmin sign-in: `admin@dodoo.com` / `dodoo_admin_local_only`. Register a server with host `postgres`, port `5432`, database `dodoo`, user `dodoo`, and password `dodoo_local_only`. From the host machine, the database port is `5433` (`DATABASE_URL` uses this port). If you change `POSTGRES_PASSWORD` in `.env`, update `DATABASE_URL` and the pgAdmin server password to match. The database is stored in Docker's named volume `dodoo_postgres` and persists across restarts. `docker compose down -v` deletes that volume and its data.

**Always open `https://dodoo.local:3000`.** Sign-in and sign-up only accept requests from a trusted address, and a login cookie belongs to one address, so a login made on `localhost` is not visible on `dodoo.local`. Replace old `http://localhost:3000` or `http://dodoo.local:3000` bookmarks. In development the local addresses (`dodoo.local`, `localhost`, `127.0.0.1`, http or https, port 3000) are accepted so a wrong bookmark does not break the form; in production only `APP_URL` and the optional `TRUSTED_ORIGINS` list are trusted. If you see "This page is opened from an address Dodoo does not recognise", open the https address above.

To stop the local services while keeping the database: `docker compose down`.

## Database workflow

- Edit models in `prisma/schema.prisma`.
- Create a named migration with `npm run db:migrate -- --name describe_change`.
- Inspect tables and data in pgAdmin or use `npm run db:studio`.
- For deployment, set the production database URL and run `npm run db:deploy` as a release step. Do not use `migrate dev` against production.
- Keep generated Prisma Client in `src/generated` out of Git; the build generates it.

## Current backend routes

- `GET/POST /api/pets` — list and create the signed-in owner's pet profiles.
- `PATCH/DELETE /api/pets/:id` — edit or archive only a profile owned by the signed-in user.
- `GET/POST /api/adoption` — public published listings and owner-authorized listing submissions (new submissions require review).
- `POST /api/adoption/:id/inquiries` — authenticated, non-owner adoption inquiries.
- `GET /api/care-centers?city=...` — active, verified providers only.
- `GET /api/products`, `GET /api/articles` — published catalog and article data.
- `POST /api/newsletter` and `GET /api/newsletter/confirm` — double opt-in email subscriptions.
- `/api/auth/*` — Better Auth sign-up, sign-in, email verification, session, sign-out, and password-recovery endpoints.

Pet reads and writes are scoped to the current user. New adoption submissions start in `PENDING_REVIEW`; the public endpoint only returns approved/published entries. Account-security, pet changes, and adoption submissions are recorded in the audit log. Sensitive account email links are sent using the configured email service, never printed as tokens in server logs.

## Email setup

For local development, the Docker Compose Mailpit server accepts SMTP on `127.0.0.1:1025`; open its inbox at `http://localhost:8025`. The sample `.env` settings are prefilled for local work. Before deploying, configure a verified sender domain and either `RESEND_API_KEY` or SMTP credentials, `EMAIL_FROM`, and the public `APP_URL` / `BETTER_AUTH_URL`.

## Deployment outline

Free-hosting walkthrough (Render + Neon + Cloudflare R2 + Resend, env table, cron, PayHere sandbox vs live, limits): **[docs/DEPLOY-FREE.md](docs/DEPLOY-FREE.md)**.


1. Push this repository to GitHub and connect it to Vercel (or build the included Docker image for another Node host).
2. Provision managed PostgreSQL with TLS and backups. Set `DATABASE_URL` in the host's secret environment settings. For Vercel, add the provider's connection pooling settings if required.
3. Configure `BETTER_AUTH_SECRET` with a cryptographically random secret, `BETTER_AUTH_URL` and `APP_URL` to the HTTPS production origin, plus the production email variables. Do not commit `.env` or credentials.
4. Run `npm run db:deploy` as a deployment/release command; deploy the app after the migration succeeds.
5. Point pgAdmin to the managed PostgreSQL host only from a trusted workstation/network. Do not expose pgAdmin or a database port publicly.
6. Add a custom domain and HTTPS, then test account verification, reset-password emails, authorization boundaries, backups, restores, and data deletion before launch.

`Dockerfile` provides a standalone production image. Vercel can use the Next.js project directly. Local pgAdmin is a development/admin tool; production PostgreSQL should be hosted as a managed service, not inside the public web container.

## Product limitations before public launch

This is an advanced project foundation, not yet a fully launched service. Adoption cards, articles, and shop products currently shown on the landing page are illustrative static content. Database endpoints are ready for live data but still need an owner/provider admin workflow and curated records. Payments, shipping/tax, maps, photo object storage/scanning, health-AI integrations, appointment reminders, moderation UI, provider verification UI, full admin dashboard, data export/deletion requests, and formal privacy/terms are not yet implemented. The health guide is an educational UI with cautious local responses; it is not veterinary care. Checkout is deliberately disabled.

For a future mobile app, keep business rules in the server APIs, add a documented/versioned API contract, and connect an Expo/React Native client with the same verified session or a mobile-appropriate token flow. Do not connect the mobile app directly to PostgreSQL.

## Features added after the QA report

| Feature | How to use / configure |
| --- | --- |
| Admin panel: review adoption listings, add care centers / products / articles, read visitor messages | `npm run make-admin -- you@example.com`. ADMIN sees everything; MODERATOR (`npm run make-admin -- you@example.com MODERATOR`) only Adoption, Articles and Messages, and the server blocks orders, products, delivery, care centers, holidays and income for them. Staff accounts show only Admin dashboard and Sign out in the account pop-up. Then just sign in normally: you land on `/admin` (the old pop-up is gone; `/#admin` also goes there) |
| Contact / Support form | Footer **Contact us** / **Support**. Messages are saved and shown in the admin panel; set `SUPPORT_EMAIL` to also get them by email |
| Post a pet for adoption, transfer on adoption | Open a pet in **My pets → Find a new home**; owner confirms the adopter in **My listings & inquiries** and the profile moves to the adopter |
| Vaccinations, allergies, reminders | Open a pet in **My pets**. Schedule `GET /api/cron/reminders` hourly with `Authorization: Bearer $CRON_SECRET` to email due reminders |
| Health record PDF | **My pets → Download health record** (`/api/pets/:id/export`). Sinhala text prints as `?` until a Sinhala font is embedded |
| Health assistant (Groq, then Gemini), with photos | Set `GROQ_API_KEY` (optional `GROQ_MODEL`) and/or `GEMINI_API_KEY` (optional `GEMINI_MODEL`). Groq is tried first; if neither answers the built-in rules reply. Red-flag rules always run first; urgent messages never go to the AI. Photos are not stored |
| Personalised home feed | First-time visitors answer 3 questions (stored in the browser); signed-in users get a feed from their pets (`/api/feed`) |
| PayHere checkout | Set `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET`, `PAYHERE_SANDBOX=true`. `APP_URL/api/payments/payhere/notify` must be reachable from the internet; orders become PAID only via that notification |

Regression tests: `BASE=http://localhost:3100 DATABASE_URL=<throw-away qa db> CRON_SECRET=… PAYHERE_MERCHANT_SECRET=… node qa/regression.mjs`

## Roles and signing in

| Role | Who | What they can do |
| --- | --- | --- |
| `OWNER` | Everyone who signs up (default) | Own pets, health records, adoption posts, orders |
| `MODERATOR` | Staff you promote | Admin panel (same as admin) |
| `ADMIN` | You | Admin panel: approve adoptions, add care centers/products/articles, read messages |
| `PROVIDER` | Reserved, not used yet | Nothing yet (planned: clinics/shops managing their own entries) |

There is no separate admin login page. Sign up and verify your email like anyone else, then promote the account from a terminal that has `DATABASE_URL`:

```
npm run make-admin -- you@example.com              # ADMIN
npm run make-admin -- helper@example.com MODERATOR # MODERATOR
npm run make-admin -- helper@example.com OWNER     # demote
```

Sign in with the normal form (sign out and in again if you were already signed in): the admin panel opens right away. Normal users never see it, and every `/api/admin/*` route also checks the role on the server.

## Before going live: checklist

1. `BETTER_AUTH_SECRET` = long random value (`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`). `BETTER_AUTH_URL` and `APP_URL` = your real https address (email links use it).
2. Real email: `RESEND_API_KEY` + `EMAIL_FROM` (a domain you verified), or Gmail SMTP for a small start.
3. `npm run db:deploy` against the production database before each release. Never run `db:seed` in production (it refuses unless `ALLOW_SAMPLE_SEED=true`).
4. `CRON_SECRET` + an hourly job calling `GET /api/cron/reminders` with `Authorization: Bearer <CRON_SECRET>`.
5. PayHere: live merchant id/secret, `PAYHERE_SANDBOX=false`, and `APP_URL/api/payments/payhere/notify` reachable from the internet.
6. Replace the sample clinics, products and pets with real ones in the admin panel; have a vet review the articles.
7. Set `TRUSTED_IP_HEADER` / `TRUSTED_PROXIES` to match your host so rate limits see real visitor addresses.
8. Run `npm run lint && npm run typecheck && npm run build`, and the QA suites in `qa/` on a throw-away database.

## Shop, delivery, photos and opening hours (admin panel)

- **Photos:** admin product and article forms upload JPG / PNG / WebP (max 5 MB; re-encoded to WebP, metadata removed). Files go to `./data/uploads` (`STORAGE_DRIVER=local`, back this folder up) or to an S3 / R2 bucket (`STORAGE_DRIVER=s3`, needs `npm i @aws-sdk/client-s3` and `MEDIA_PUBLIC_BASE_URL`; the s3 driver is not tested without credentials). Sample photos live in `public/samples` (`node scripts/fetch-samples.mjs`, `node scripts/check-images.mjs`).
- **Delivery:** checkout asks for a Sri Lankan mobile number, address, district and city. **Delivery is free all over Sri Lanka** (every order has shipping 0); the only choice in the admin dashboard is whether a district is switched on.
- **Orders:** **Admin > Orders** moves an order PAID > PROCESSING > SHIPPED (courier + tracking number, customer is emailed) > DELIVERED, or cancels it before shipping. Mark an order REFUNDED only after refunding in the PayHere dashboard.
- **Opening hours:** each day is Closed, Open 24 hours, or one/two time ranges (set "Closes after midnight" for late hours). Tick "Closed on Poya days" / "Closed on public holidays" per care center; enter the real dates under **Admin > Holidays** (never guessed, they change every year). **Closures** handle "closed 24-26 Dec" or "short hours on 31 Dec" for one center.
- **Testing PayHere on your own computer:** PayHere cannot reach `localhost`, so after paying in the sandbox run `node scripts/simulate-payhere-notify.mjs <orderId> 2` to send the signed "paid" notification yourself.
- **Checks:** `npx tsx qa/hours-test.ts` (opening hours), `qa/regression.mjs` (API, 165 checks), `qa/ui-test.mjs` (browser flows and button sweep), `qa/part-c.mjs` (390 px / 1280 px check with screenshots in `qa/screens`).

## Pets, adoption, payments and HTTPS (2026-12-03)

- **Private pets vs adoption.** "My pets" holds private profiles (`Pet.profileKind = OWNED`). They can never reach the public site. Giving a pet away uses the separate **Rehome a pet** form (`POST /api/rehome`), which creates its own record (`REHOME`) and a listing that staff must approve. The single filter for "what the public may see" is `publicListingWhere()` in `lib/adoption.ts`.
- **Photos.** Pets and listings take up to 5 photos (JPEG, PNG or WebP, max 5 MB each; re-encoded to WebP, EXIF removed). Form rules live in `lib/pet-input.ts` and are mirrored inline in `public/app.js`.
- **Moderation.** Staff approve, reject (reason required) or unpublish (reason required). The owner is notified with the reason and can edit and resubmit.
- **Paying and delivery.** An order becomes PAID only through PayHere's signed server notification (`/api/payments/payhere/notify`). Staff can ship only a PAID order (the `ORDER_MOVES` table in `lib/orders.ts`). Unpaid orders release their stock after 30 minutes on their own (lazy expiry; `/api/cron/orders` still works); a customer can hold 3 open unpaid orders. A payment that arrives after the item sold out is still PAID and shows a red "needs attention" note to staff.
- **No public URL locally.** PayHere's servers cannot reach `localhost` or `dodoo.local`, so use the simulator after you pay in the sandbox: `node scripts/simulate-payhere-notify.mjs <orderId> [2|0|-1|-2|-3]`. Add `--bad-signature`, `--bad-merchant`, `--bad-amount` or `--bad-currency` to prove a forged notification is refused. A real sandbox end-to-end test needs a public HTTPS address (tunnel or deployed host).
- **HTTPS locally.** `npm run dev:https` serves `https://dodoo.local:3000` with a certificate from mkcert (`certs/`, git-ignored). `APP_URL` and `BETTER_AUTH_URL` must be that https address, otherwise PayHere return/notify URLs and cookies point at the wrong place. In production the app refuses to start unless both are https. See `docs/DEPLOY-HTTPS.md` (the production part is not tested).
- **Rollback.** Before the split migration a backup was written to `backups/dodoo-backup-before-split.sql`. To restore: `docker exec dodoo-postgres-1 psql -U dodoo -d postgres -c "DROP DATABASE dodoo WITH (FORCE)" -c "CREATE DATABASE dodoo"`, then `docker cp backups/dodoo-backup-before-split.sql dodoo-postgres-1:/tmp/restore.sql` and `docker exec dodoo-postgres-1 psql -U dodoo -d dodoo -f /tmp/restore.sql` (check the container name with `docker ps`).

## Stock, delivery and the admin dashboard (2026-12-03)

- **Stock leaves the shelf only after payment.** Pressing Pay creates an unpaid order but does not reserve or reduce stock, so a customer who closes the PayHere tab loses nothing and the bag stays full. Stock is taken once, in the same step that PayHere's signed notification makes the order Paid. If two people pay for the last unit, both are Paid, the second is flagged "Paid but out of stock" (red note in the admin, an email and a notification to that customer) and stock never goes below 0. Old orders that already took stock at checkout keep working (no double take, given back once on cancel).
- **Free delivery everywhere.** `deliveryFeeMinor()` returns 0 for an active district; the district fee table and `SHIPPING_FEE_MINOR` are ignored.
- **Emails:** the customer gets one email when an order is paid, shipped (courier and tracking number) and delivered.
- **Admin dashboard: `/admin`** (staff only; everyone else sees the normal 404). Overview (income today / this week / this month / all time, 30-day chart, what needs doing, low stock, top products), Orders (filters, search, detail page, ship / deliver / cancel / refund, CSV export), Products (inline price and stock, add / edit / unpublish), Care centers (weekly opening hours editor, Poya / public-holiday closing, closures), Holidays (dates typed in from the official calendar, warning when no Poya days are entered), Articles (draft or publish, cover upload), Adoption (approve, reject or unpublish with a reason), Messages, Delivery. Income = total of orders that are Paid, Packing, Shipped or Delivered, counted on the day the payment was confirmed (Sri Lanka time), refunds excluded, before PayHere's fees. Articles, care centers and holidays are still edited in the older admin pop-up (`/#admin`, linked as "More tools").
- **Staff sign-in** goes straight to `/admin`; the header shows "Admin dashboard" for staff. Make a staff user with `npm run make-admin -- <email>`.
- **PayHere "Unauthorized payment request"** means the shop was opened at an address that is not the one PayHere has the secret for. Open `https://dodoo.local:3000`. See `docs/PAYHERE-SETUP.md`; `npx tsx scripts/payhere-diagnose.mjs` checks it again.
- **Rollback:** the database backup made before this change is `backups/dodoo-backup-before-admin.sql` (restore as in the section above, using that file).
