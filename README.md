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
   npm run dev
   ```

4. Open the app at `http://localhost:3000`, pgAdmin at `http://localhost:5050`, and the test email inbox at `http://localhost:8025`.

Local pgAdmin sign-in: `admin@dodoo.com` / `dodoo_admin_local_only`. Register a server with host `postgres`, port `5432`, database `dodoo`, user `dodoo`, and password `dodoo_local_only`. From the host machine, the database port is `5433` (`DATABASE_URL` uses this port). If you change `POSTGRES_PASSWORD` in `.env`, update `DATABASE_URL` and the pgAdmin server password to match. The database is stored in Docker's named volume `dodoo_postgres` and persists across restarts. `docker compose down -v` deletes that volume and its data.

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
| Admin panel: review adoption listings, add care centers / products / articles, read visitor messages | `npm run make-admin -- you@example.com`. Then just sign in normally: the panel opens by itself. Reopen it with `/#admin` |
| Contact / Support form | Footer **Contact us** / **Support**. Messages are saved and shown in the admin panel; set `SUPPORT_EMAIL` to also get them by email |
| Post a pet for adoption, transfer on adoption | Open a pet in **My pets → Find a new home**; owner confirms the adopter in **My listings & inquiries** and the profile moves to the adopter |
| Vaccinations, allergies, reminders | Open a pet in **My pets**. Schedule `GET /api/cron/reminders` hourly with `Authorization: Bearer $CRON_SECRET` to email due reminders |
| Health record PDF | **My pets → Download health record** (`/api/pets/:id/export`). Sinhala text prints as `?` until a Sinhala font is embedded |
| Health assistant on Gemini, with photos | Set `GEMINI_API_KEY` (optional `GEMINI_MODEL`). Red-flag rules always run first; urgent messages never go to the AI. Photos are not stored |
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
- **Delivery:** checkout asks for a Sri Lankan mobile number, address, district and city. The fee comes from **Admin > Delivery fees** (empty fee = `SHIPPING_FEE_MINOR`; switch a district off to stop deliveries there). Stock is held for 30 minutes while the customer pays; call `GET /api/cron/orders` (Bearer `CRON_SECRET`) every few minutes to release unpaid orders.
- **Orders:** **Admin > Orders** moves an order PAID > PROCESSING > SHIPPED (courier + tracking number, customer is emailed) > DELIVERED, or cancels it before shipping. Mark an order REFUNDED only after refunding in the PayHere dashboard.
- **Opening hours:** each day is Closed, Open 24 hours, or one/two time ranges (set "Closes after midnight" for late hours). Tick "Closed on Poya days" / "Closed on public holidays" per care center; enter the real dates under **Admin > Holidays** (never guessed, they change every year). **Closures** handle "closed 24-26 Dec" or "short hours on 31 Dec" for one center.
- **Testing PayHere on your own computer:** PayHere cannot reach `localhost`, so after paying in the sandbox run `node scripts/simulate-payhere-notify.mjs <orderId> 2` to send the signed "paid" notification yourself.
- **Checks:** `npx tsx qa/hours-test.ts` (opening hours), `qa/regression.mjs` (API, 165 checks), `qa/ui-test.mjs` (browser flows and button sweep), `qa/part-c.mjs` (390 px / 1280 px check with screenshots in `qa/screens`).
