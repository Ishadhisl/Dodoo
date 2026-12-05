// Quick test of lib/client-ip.ts:  npx tsx qa/client-ip-test.ts
import { clientIp } from "../lib/client-ip";

let failed = 0;
const run = (name: string, env: { header?: string; proxies?: string }, headers: Record<string, string>, want: string) => {
  if (env.header === undefined) delete process.env.TRUSTED_IP_HEADER; else process.env.TRUSTED_IP_HEADER = env.header;
  if (env.proxies === undefined) delete process.env.TRUSTED_PROXIES; else process.env.TRUSTED_PROXIES = env.proxies;
  const got = clientIp(new Headers(headers));
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  -> ${got}${ok ? "" : `  (wanted ${want})`}`);
};

// Default: right-most x-forwarded-for entry (same as before this change).
run("default, single value", {}, { "x-forwarded-for": "203.0.113.7" }, "203.0.113.7");
run("default, chain takes the right-most", {}, { "x-forwarded-for": "9.9.9.9, 10.28.62.74" }, "10.28.62.74");
run("default, no header", {}, {}, "unknown");

// Render-like chain with TRUSTED_PROXIES: [what the visitor typed], real visitor, Render's own 10.x proxy.
const P = { proxies: "10.0.0.0/8" };
run("proxies: visitor then proxy", P, { "x-forwarded-for": "203.0.113.7, 10.28.62.74" }, "203.0.113.7");
run("proxies: a fake address typed by the visitor is never reached", P, { "x-forwarded-for": "8.8.8.8, 203.0.113.7, 10.28.62.74" }, "203.0.113.7");
run("proxies: no proxy in the chain", P, { "x-forwarded-for": "203.0.113.7" }, "203.0.113.7");
run("proxies: every hop is ours -> unknown", P, { "x-forwarded-for": "10.1.1.1, 10.28.62.74" }, "unknown");
run("proxies: garbage inside the chain -> unknown", P, { "x-forwarded-for": "203.0.113.7, not-an-ip" }, "unknown");
run("proxies: IPv4-mapped IPv6 proxy", P, { "x-forwarded-for": "203.0.113.7, ::ffff:10.0.0.5" }, "203.0.113.7");
run("proxies: IPv6 visitor", { proxies: "10.0.0.0/8, fd00::/8" }, { "x-forwarded-for": "2001:db8::1, fd12::5" }, "2001:db8::1");
run("proxies: bad entries are ignored (right-most again)", { proxies: "abc, 10.0.0.0/99, 10.0.0.0/x" }, { "x-forwarded-for": "9.9.9.9, 10.28.62.74" }, "10.28.62.74");

// A header the host overwrites (Cloudflare / nginx).
run("cf-connecting-ip", { header: "cf-connecting-ip" }, { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" }, "203.0.113.9");
run("cf-connecting-ip missing -> unknown (x-forwarded-for is not used)", { header: "cf-connecting-ip" }, { "x-forwarded-for": "1.1.1.1" }, "unknown");
run("header list: first header wins", { header: "cf-connecting-ip, x-forwarded-for", proxies: "10.0.0.0/8" }, { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.4, 10.1.1.1" }, "203.0.113.9");
run("header list: falls back to the chain", { header: "cf-connecting-ip, x-forwarded-for", proxies: "10.0.0.0/8" }, { "x-forwarded-for": "198.51.100.4, 10.1.1.1" }, "198.51.100.4");

// Keys stay short.
run("long garbage is capped at 64 characters", {}, { "x-forwarded-for": "a".repeat(500) }, "a".repeat(64));

delete process.env.TRUSTED_IP_HEADER; delete process.env.TRUSTED_PROXIES;
console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
process.exit(failed ? 1 : 0);
