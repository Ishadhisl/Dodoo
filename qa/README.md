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
