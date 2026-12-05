# Dodoo – free hosting guide (Render + Neon + Cloudflare R2 + Resend)

Dodoo is **one Next.js app** (pages and API together), one PostgreSQL database and one place for uploaded photos. This guide uses free plans only.
Nothing here has been deployed by the project author; items marked **NOT VERIFIED** were not tested against the real service.

| Part | Free service | Why |
|---|---|---|
| App (frontend + API) | Render **Web Service**, Docker, Free plan | runs the existing `Dockerfile` |
| Database | Neon **Free** (PostgreSQL) | plain Postgres, works with Prisma |
| Photos | Cloudflare R2 (S3-compatible) | Render's disk is wiped on every restart/deploy, so local uploads would be lost |
| Email | Resend (HTTPS API) | Render Free blocks SMTP ports, so `MAIL_*` will not work there |
| Scheduled calls | cron-job.org **or** the GitHub workflow in `.github/workflows/cron.yml` | Render Free has no cron |

Any other host works too if it can run the Dockerfile and give an https address.

## 1. Accounts you create yourself

GitHub (code), Neon, Cloudflare (R2), Render, Resend, cron-job.org (optional), PayHere (sandbox first). R2 may ask for a payment card to enable it even though the free allowance is enough **(NOT VERIFIED – check at signup)**.

## 2. Database (Neon)

1. Create a project; region closest to your users (e.g. Singapore). Database name e.g. `dodoo`.
2. Copy two connection strings from *Connect*:
   - **pooled** (host contains `-pooler`) → `DATABASE_URL` for the running app
   - **direct** (no `-pooler`) → `DIRECT_URL`, used only by Prisma migrations (`prisma.config.ts` prefers `DIRECT_URL`)
3. Both must end with `?sslmode=require`.
4. From your own PC, in the project folder (PowerShell), apply the schema to Neon:
   ```powershell
   $env:DIRECT_URL = "<direct connection string>"
   npx prisma migrate deploy
   ```
   `migrate deploy` only applies existing migrations. The Docker image has no Prisma CLI, so migrations are always run from your PC (or CI), never by the app.
5. **Do not run `npm run db:seed` against production** – it inserts sample data. The 25 delivery districts are created by the migration itself.
6. Create your admin: first register on the live site, then
   ```powershell
   $env:DATABASE_URL = "<direct connection string>"
   npm run make-admin -- you@example.com ADMIN
   ```
   (`MODERATOR` = adoption/articles/messages only. Anyone else is a customer.)
7. Add the Poya/public holidays in **/admin → Holidays** from the official calendar; the app never guesses them.

Limits (Neon Free, check current numbers): small storage (~0.5–1 GB), limited compute hours per month, and the database **scales to zero** after idle time, so the first request after a quiet period is slower **(NOT VERIFIED exact figures)**.

## 3. Photo storage (Cloudflare R2)

1. Create a bucket (e.g. `dodoo-media`).
2. Make photos publicly readable: enable the bucket's public `r2.dev` URL (fine for testing) or attach a custom domain you own (better for live). Copy the public base URL → `MEDIA_PUBLIC_BASE_URL` (no trailing slash).
3. *R2 → Manage API tokens* → create a token with **Object Read & Write** on that bucket. You get an Access Key ID and Secret.
4. The endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.
5. Env: `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION=auto`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL`. Leave `S3_FORCE_PATH_STYLE` unset for R2.
6. Files are stored as `media/<uuid>.webp` and served directly from `MEDIA_PUBLIC_BASE_URL/media/<uuid>.webp`.

The S3 code was tested against a **fake local S3 server** (correct path, signing, content type, delete). It was **not tested against real R2 (NOT VERIFIED)** – upload one product photo right after deploying.
Other S3-compatible stores (Backblaze B2, Supabase Storage S3, AWS S3) use the same variables.

## 4. Email (Resend)

1. Create an API key → `RESEND_API_KEY`; set `EMAIL_FROM` (e.g. `Dodoo <orders@yourdomain>`).
2. Without a verified domain Resend only lets you send test mail from its own sandbox address, and only to your own email **(NOT VERIFIED – check Resend docs)**. Real customer emails (order paid, shipped, password reset, reminders) need a domain you own and verify. A free `*.onrender.com` address cannot be verified for email.
3. Do not rely on `MAIL_HOST` (SMTP) on Render Free: outbound SMTP ports are blocked there. **Tested 2026-12-05 with Gmail SMTP (465):** sign-up waited about 2 minutes for the connection and no mail arrived. The app now gives up after 10 seconds and logs `[email] SMTP send failed`. Use Resend (HTTPS) with a domain you own, or the Gmail relay below.

### 4b. No domain yet: Gmail relay through Google Apps Script (HTTPS)

A small Google Apps Script web app sends the mail from **your own Gmail** (about 100 mails per day, they also show in your "Sent" folder). The app calls it over HTTPS, which Render Free allows. Mail from your Gmail address passes spam checks, so it normally reaches the inbox of other people too.

1. Open `docs/mail-relay.gs`, follow the numbered steps in its first lines (new script, paste, set `SECRET`, press Run on `authorize`, deploy as **Web app**, Execute as **Me**, access **Anyone**), and copy the web app URL (ends with `/exec`).
2. In Render set `MAIL_RELAY_URL` (that URL) and `MAIL_RELAY_SECRET` (the same string as `SECRET` in the script), keep `EMAIL_FROM` (for example `Dodoo <you@gmail.com>`; only the name "Dodoo" is used, Gmail always sends from your own address), and **remove** `RESEND_API_KEY` and the `MAIL_HOST`/`MAIL_PORT`/`MAIL_SECURE`/`MAIL_USER`/`MAIL_PASSWORD` variables (they do not work on Render Free).
3. Order of use inside the app: Resend (if `RESEND_API_KEY` is set), then the relay, then SMTP.
4. Check: create an account with a plus-address of your Gmail (`you+test1@gmail.com`); the verification mail should arrive within a few seconds. If not, the Render logs say why (`[email] The mail relay refused the message ...`): an HTML answer means the deployment is not "Anyone", `forbidden` means the two secrets differ.
5. The relay is a stop-gap: the daily limit is small and a leaked secret would let someone send mail as you. Move to Resend with your own domain before real launch (`qa/mail-relay-test.ts` tests the app side, the script itself cannot be tested without your Google account).

## 5. App (Render)

1. Push the project to **your** GitHub repo (the author did not push anything). Check `git status` first – `.env`, `data/`, `certs/`, `backups/` must not be committed (they are in `.gitignore`).
2. Render → *New → Blueprint* → pick the repo (it reads `render.yaml`), or *New → Web Service → Docker* and enter the same values by hand. `render.yaml` itself was **not tested (NOT VERIFIED)**.
3. Fill every variable marked `sync: false` (table below). Use the Render address, e.g. `https://dodoo-xxxx.onrender.com`, for `APP_URL` and `BETTER_AUTH_URL`.
4. **Important:** `APP_URL` and `MEDIA_PUBLIC_BASE_URL` are read while the image is *built* (they shape the Content-Security-Policy). Render passes service env vars to the Docker build, but if you change either one later you must **redeploy (rebuild)**, not just restart.
5. Health check path is `/api/live` (does not touch the database, so a sleeping database never marks the app unhealthy). `/api/health` additionally checks the database.
6. Free web service builds can run out of memory on very small plans **(NOT VERIFIED)**; if the build is killed, build the image elsewhere or upgrade temporarily.
7. Generate secrets locally, never commit them:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
   Use one value for `BETTER_AUTH_SECRET` and a different one for `CRON_SECRET`.

### Required checks after the first deploy

- `https://<app>/api/live` → `{"status":"ok"}`; `/api/health` → database ok.
- Response headers of `/` contain `upgrade-insecure-requests` and your `MEDIA_PUBLIC_BASE_URL` origin in `img-src` (DevTools → Network → `/` → Headers).
- Register, sign in, upload a product photo, see it in the shop.
- **Client IP / rate limiting:** limits are stored in the database per IP. On Render the right-most `x-forwarded-for` entry is Render's own private proxy address (`10.x.x.x`, seen in the `RateLimit` keys), so with the default settings **every visitor shares one limit** (for example the AI assistant's 30 questions per hour for the whole site) and Better Auth logs "Rate limiting could not determine a client IP". Fix: sign in as admin, open `https://<app>/api/admin/client-ip`, look at which header holds **your own** public address, then set in Render:
  - `TRUSTED_IP_HEADER=<that header>` (Render sits behind Cloudflare, so `cf-connecting-ip` is the usual one; it is overwritten by the proxy, so visitors cannot fake it), or
  - `TRUSTED_PROXIES=10.0.0.0/8` if only `x-forwarded-for` carries it (the app then skips your own proxies from the right).
  Open `/api/admin/client-ip` again: `resolved` must now be your own address. Both settings accept a comma separated list.

## 6. Scheduled jobs

Both endpoints are `GET`, header `Authorization: Bearer <CRON_SECRET>` (compared in constant time; wrong or missing → 401).

| Endpoint | How often | What it does |
|---|---|---|
| `/api/cron/reminders` | hourly | pet vaccination/care reminder emails |
| `/api/cron/orders` | optional, every 15 min | cancels unpaid orders older than 30 min and returns stock (this also happens automatically whenever someone opens the shop or places an order) |

**cron-job.org:** new job, URL `https://<app>/api/cron/reminders`, schedule hourly, *Advanced → Headers* add `Authorization: Bearer <CRON_SECRET>`; press *Test run* and expect HTTP 200. A sleeping Render app needs ~30–60 s to wake, so raise the job's timeout if offered **(NOT VERIFIED)**.
**GitHub Actions alternative:** repo → Settings → Secrets → `APP_URL`, `CRON_SECRET`; the workflow runs hourly and can be started by hand (*Actions → Run workflow*). Scheduled runs can be delayed and are paused after 60 days without repo activity **(NOT VERIFIED)**.
A cron ping every <15 min would also keep the free app awake, but Render's free monthly instance hours may then run out – read the current Render free-plan rules before relying on it.

## 7. PayHere

Sandbox and live are **different accounts, different merchant IDs and secrets**. Never mix them.

**Sandbox (testing, works on a free host):**
1. sandbox.payhere.lk → register → *Domains & Credentials* → add the exact host of `APP_URL` (e.g. `dodoo-xxxx.onrender.com`) → note Merchant ID and Merchant Secret.
2. Env: `PAYHERE_SANDBOX=true`, `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET`.
3. Pay with PayHere's published sandbox test cards. The notify URL (`<APP_URL>/api/payments/payhere/notify`) must be reachable from the internet – it is, once deployed. Orders become PAID **only** when this notification arrives.

**Live (real money):** PayHere requires a registered business, a business bank account in LKR, and approval of your domain by PayHere. This project **cannot confirm that PayHere accepts any free hosting subdomain (such as `*.onrender.com`) for a live account** – ask PayHere support before planning to go live on one, and expect to need your own domain. Then set `PAYHERE_SANDBOX=false` with the live Merchant ID/Secret and redeploy.

**Free-plan risk:** if the app is asleep when PayHere sends its notification, the request can time out. PayHere retries, but the exact retry rules are **NOT VERIFIED**; the customer may see an order as unpaid for a while. Do not take real payments on a sleeping free instance.

## 8. Environment variables

Never put values in git. Public (not secret): `APP_URL`, `BETTER_AUTH_URL`, `MEDIA_PUBLIC_BASE_URL`, `PAYHERE_SANDBOX`, `STORAGE_DRIVER`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`. Everything else is secret.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | yes | `production` (set in `render.yaml`) |
| `APP_URL` | yes | public https address; used for PayHere return/notify URLs, email links, CSP. App refuses `http://` in production |
| `BETTER_AUTH_URL` | yes | same as `APP_URL` (sign-in service) |
| `BETTER_AUTH_SECRET` | yes | signs sessions; ≥32 random chars; server will not start without it |
| `TRUSTED_ORIGINS` | no | extra allowed origins, comma separated (e.g. a custom domain) |
| `DATABASE_URL` | yes | Neon **pooled** string |
| `DIRECT_URL` | for migrations | Neon **direct** string; only on your PC |
| `CRON_SECRET` | yes | Bearer token for `/api/cron/*` |
| `STORAGE_DRIVER` | yes | `s3` on a free host (`local` loses files) |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | with `s3` | bucket access |
| `S3_FORCE_PATH_STYLE` | no | `true` only for stores that need path-style URLs |
| `MEDIA_PUBLIC_BASE_URL` | with `s3` | public URL of the bucket |
| `LOCAL_UPLOAD_DIR` | no | only for `local` driver |
| `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET`, `PAYHERE_SANDBOX` | for payments | see section 7 |
| `RESEND_API_KEY`, `EMAIL_FROM` | for email | section 4 |
| `MAIL_RELAY_URL`, `MAIL_RELAY_SECRET` | no | Gmail relay through Google Apps Script (works on Render Free without a domain), section 4b |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD` | no | SMTP alternative (not on Render Free) |
| `SUPPORT_EMAIL` | no | where contact-form messages are sent |
| `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_VISION_MODEL` | no | AI assistant (tried first). Free plan, no card. Default model `qwen/qwen3.8-27b` also reads photos; `GROQ_VISION_MODEL` only if you pick a text-only model |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | no | AI assistant fallback. **Google refuses some hosting IPs** ("User location is not supported", seen from Render Singapore), so prefer Groq on a free host. Without any key the built-in rule replies are used |
| `WHATSAPP_COMMUNITY_URL` | no | `https://chat.whatsapp.com/...` button on the home page |
| `TRUSTED_IP_HEADER`, `TRUSTED_PROXIES` | **yes on Render** | how the visitor IP is read (rate limiting); without them all visitors share one limit. Check with `/api/admin/client-ip`, see section 5 |

Delivery fees are managed in **/admin → Delivery** (not an env var). `SHIPPING_FEE_MINOR` is no longer used.

## 9. Free-plan limitations (summary)

- **Render Free sleeps** after ~15 min without traffic; the next visit waits a cold start (tens of seconds). Disk is temporary. Monthly free hours are limited.
- **Neon Free** scales to zero (extra delay on the first query) and has storage and compute caps.
- **R2 / Resend / cron-job.org / GitHub Actions** have free quotas; check them before launch.
- Slow first request + sleeping app = possible delayed PayHere confirmations (section 7).
- No backups are included on free plans. Export the database regularly (`pg_dump` against the Neon direct URL).

Plan numbers change often; read each provider's current pricing page.

## 10. Update procedure

New code: push to GitHub → in Render press *Manual Deploy* (auto-deploy is off). If the change includes `prisma/migrations/*`, run `npx prisma migrate deploy` (section 2, step 4) **before** or right after the deploy. Never use `migrate reset` or `db:seed` on production.
