// Quick test of the Google Apps Script mail relay in lib/email.ts:  npx tsx qa/mail-relay-test.ts
// A local server pretends to be the Apps Script web app, including its habit of answering a POST with a 302 redirect to the result.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { sendEmail, htmlToText } from "../lib/email";

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };

const SECRET = "test-secret-not-real";
let mode: "ok" | "forbidden" | "html" = "ok";
const received: Record<string, string>[] = [];
const server = http.createServer((req, res) => {
  if (req.method === "POST") {
    let raw = ""; req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw); received.push(body);
      res.writeHead(302, { Location: `/echo?mode=${mode === "ok" && body.secret !== SECRET ? "forbidden" : mode}` }); res.end();
    });
    return;
  }
  const answer = new URL(req.url!, "http://x").searchParams.get("mode");
  if (answer === "html") { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<html>Sign in - Google Accounts</html>"); return; }
  res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(answer === "ok" ? { ok: true } : { ok: false, error: "forbidden" }));
});
(async () => {
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as AddressInfo).port;

process.env.EMAIL_FROM = "Dodoo <hello@example.test>";
delete process.env.RESEND_API_KEY; delete process.env.MAIL_HOST;
process.env.MAIL_RELAY_URL = `http://127.0.0.1:${port}/macros/s/TEST/exec`;
process.env.MAIL_RELAY_SECRET = SECRET;
const fails = async (fn: () => Promise<void>) => { try { await fn(); return false; } catch { return true; } };
const quiet = console.error; console.error = () => {};   // the app logs the reason of every refusal

await sendEmail("owner@example.test", "Verify your Dodoo email", '<p>Welcome!</p><p><a href="https://dodoo.test/verify?t=1&amp;x=2">Verify email address</a></p>');
const sent = received[0];
check("relay: a message is delivered through the 302 redirect", received.length === 1);
check("relay: body carries secret, recipient, subject, html, text and sender name", sent?.secret === SECRET && sent.to === "owner@example.test" && sent.subject === "Verify your Dodoo email" && /<a href/.test(sent.html) && sent.name === "Dodoo", JSON.stringify({ name: sent?.name }));
check("relay: plain-text twin keeps the link readable", /Verify email address \(https:\/\/dodoo\.test\/verify\?t=1&x=2\)/.test(sent?.text ?? ""), sent?.text?.replace(/\n/g, " | "));

process.env.MAIL_RELAY_SECRET = "a-wrong-secret";
check("relay: a wrong secret is refused by the script and sendEmail throws", await fails(() => sendEmail("owner@example.test", "x", "<p>x</p>")));
process.env.MAIL_RELAY_SECRET = SECRET;

mode = "html";
check("relay: a Google sign-in page instead of JSON (wrong deployment settings) throws", await fails(() => sendEmail("owner@example.test", "x", "<p>x</p>")));
mode = "ok";

const before = received.length;
process.env.MAIL_RELAY_URL = "https://evil.example/macros/s/TEST/exec";
check("relay: an address that is not script.google.com is refused without any request", (await fails(() => sendEmail("owner@example.test", "x", "<p>x</p>"))) && received.length === before);
process.env.MAIL_RELAY_URL = "http://script.google.com/macros/s/TEST/exec";
check("relay: plain http to script.google.com is refused", await fails(() => sendEmail("owner@example.test", "x", "<p>x</p>")));

process.env.MAIL_RELAY_URL = "http://127.0.0.1:9/macros/s/TEST/exec";
const t0 = Date.now();
check("relay: an unreachable relay fails quickly", (await fails(() => sendEmail("owner@example.test", "x", "<p>x</p>"))) && Date.now() - t0 < 10000, `${Date.now() - t0} ms`);

delete process.env.MAIL_RELAY_URL; delete process.env.MAIL_RELAY_SECRET;
check("no provider configured: sendEmail throws", await fails(() => sendEmail("owner@example.test", "x", "<p>x</p>")));
console.error = quiet;

check("htmlToText: paragraphs, entities and tags", htmlToText("<p>A &amp; B</p><p>Line<br>two</p><ul><li>one</li></ul>") === "A & B\nLine\ntwo\none");

server.close();
console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
process.exit(failed ? 1 : 0);
})();
