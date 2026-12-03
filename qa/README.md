# Dodoo QA files

- `api-test-results.json` - raw results of the 105 automated API checks run on 2026-12-01 (PASS / FAIL / INFO, with the evidence for each).
- `api-qa-harness.mjs` - the script that produced them. It starts a throw-away PostgreSQL (`embedded-postgres`), a local mail catcher (`smtp-server`, `mailparser`), runs `next start` on port 3100 and then sends the HTTP requests.

The harness is a record of what was tested. It was run in a Linux sandbox and has the sandbox paths (`~/qa-sandbox/app` for the project, `~/qa-sandbox/tools` for the test-only packages) written near the top. To run it on your own machine, change those two paths, run `npm install embedded-postgres smtp-server mailparser pg` in the tools folder, run `npm run build` in the project, then `node api-qa-harness.mjs`. It never touches your real database or `.env`.

The full report (defects, requirement coverage, regression checklist) is the "Dodoo website - QA report" document.

## Added on 2026-12-02
- `test-report.md` - the full test report (API regression, 58 browser flow tests, a click on every control of the landing page, accessibility audit, bugs found and fixed, what was not covered).
- `regression.mjs` - API regression suite (62 checks) for the fixes and requirements 2-10. Needs a throw-away database whose name contains `qa` or `test`.
- `ui-test.mjs` - browser tests through headless Chrome (`flows` = 58 end-to-end tests, `sweep` = click every control on the landing page). Run: `node --experimental-websocket qa/ui-test.mjs <output-folder> flows`. Needs Chrome, Mailpit (localhost:8025) and a QA server on localhost:3100 started against a throw-away database with `MAIL_HOST=127.0.0.1 MAIL_PORT=1025`.
- `a11y-audit.mjs` - automatic accessibility check (contrast, text size, labels, alt text, duplicate ids).

## Added 2026-12-03
- `regression.mjs` now has 73 checks (contact form: validation, rate limit, staff-only inbox). `ui-test.mjs`: 65 flow tests (CT1/CT2 contact form + admin inbox) and a 71-control sweep (links with `data-action` are clicked, not just checked).
- Results of the last run: API 73/73, flows 65/65, sweep 71/71 OK, accessibility audit 0 problems.

## Added 2026-12-04: pets, adoption, payments, HTTPS

All of these use the throw-away database `dodoo_qa` (never the real one) and a QA server on port 3100. Build the QA server with `APP_URL=http://localhost:3100 BETTER_AUTH_URL=http://localhost:3100 npm run build` (the CSP is fixed at build time and an https APP_URL would add `upgrade-insecure-requests`).

| File | What it proves | Command |
|---|---|---|
| `pets-adoption.mjs` | private pets, photos, rehome form, moderation, privacy, separation, adoption completion (95 checks) | `BASE=… DATABASE_URL=…dodoo_qa UPLOAD_DIR=./data/qa-uploads node qa/pets-adoption.mjs` |
| `payments.mjs` | checkout, forged and replayed notifications, stock, expiry, delivery rule, the full journey with the real simulator script (56 checks) | `… QA_MERCHANT_ID=… QA_SECRET=… QA_CRON_SECRET=… node qa/payments.mjs` |
| `ui-test.mjs <absolute outDir> pa` | browser flows PA0-PA17 at 390 and 1280 px (forms, photos, rehome, admin, payment return, admin orders) | `node --experimental-websocket qa/ui-test.mjs "$(pwd -W)/qa/screens/pets-adoption" pa` |
| `https-check.mjs`, `https-cookies.mjs`, `https-production.mjs` | the https page loads without a certificate error, cookie flags, production headers and the refusal to start on an http APP_URL | see the header of each file |
| `copy-sample-data.sh` | copies only the sample rows from the dev database into `dodoo_qa` (we never run `db:seed`) | `bash qa/copy-sample-data.sh` |

Notes: `regression.mjs` and the `flows` mode are not repeatable on the same database; recreate `dodoo_qa` (`DROP DATABASE … WITH (FORCE)`, `prisma migrate deploy`, `copy-sample-data.sh`) before each full run. The browser harness needs an absolute output folder.

## Added 2026-12-03: stock after payment, free delivery, admin dashboard

| File | What it proves | Command |
|---|---|---|
| `payments.mjs` (extended, 68 checks) | stock is only taken after the verified payment; two buyers for the last unit; legacy reserved orders; free delivery in all 25 districts; delivered email; the whole journey with the real simulator script | as before |
| `admin-dashboard.mjs` (new, 43 checks) | /admin and every admin API are staff only (404 / 401 / 403), income maths around Sri Lanka midnight, counts, filters, order pages, CSV, delivery toggles | `BASE=… DATABASE_URL=…dodoo_qa node qa/admin-dashboard.mjs` |
| `ui-test.mjs <absolute dir> pa` (PA0-PA17 and PB0-PB9) | browser flows at 390 and 1280 px, including the dashboard, a closed PayHere tab, a bag line that ran out | as before |
| `make-qa-admin.mjs` + `a11y-audit.mjs` | the accessibility audit now also covers 9 admin pages (set A11Y_ADMIN_EMAIL / A11Y_ADMIN_PASSWORD) | `A11Y_ADMIN_EMAIL=$(node qa/make-qa-admin.mjs) A11Y_ADMIN_PASSWORD='Passw0rd!QA' node --experimental-websocket qa/a11y-audit.mjs <dir>` |

Run `regression.mjs`, the UI `flows` mode and the PA/PB mode each on a freshly created `dodoo_qa` (they leave data behind that the next run trips over: care centers, pet names, messages).

## Added 2026-12-03: all admin tools live in /admin

Care centers, Holidays and Articles are now pages in `/admin` and the old admin pop-up was removed from `public/app.js`. `ui-test.mjs` tests O2 (care center), O3 (article with cover), O5 (product) and CT2 (messages) now drive those pages. QA builds can use `NEXT_DIST_DIR=.next-qa` so they never overwrite the folder of a running `npm run dev:https`. The `a11y-audit.mjs` list includes the three new pages.

`admin-dashboard.mjs` ACC-05 and ACC-09..ACC-12 now cover roles: a MODERATOR is redirected away from money / store pages, gets 403 from their APIs, and keeps listings, messages and articles; an ADMIN keeps everything.
