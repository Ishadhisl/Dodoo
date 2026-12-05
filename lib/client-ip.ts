import { BlockList, isIP } from "node:net";

const splitList = (value?: string) => (value ?? "").split(",").map((part) => part.trim()).filter(Boolean);

let cached: { raw: string; list: BlockList | null } | null = null;

/** TRUSTED_PROXIES (comma separated IPs and CIDR ranges, e.g. "10.0.0.0/8") as a BlockList. Malformed entries are ignored. */
function trustedProxyList(): BlockList | null {
  const raw = process.env.TRUSTED_PROXIES ?? "";
  if (cached?.raw === raw) return cached.list;
  const list = new BlockList();
  let added = 0;
  for (const entry of splitList(raw)) {
    const [address, prefix, ...rest] = entry.split("/");
    const version = isIP(address);
    if (!version || rest.length) continue;
    const family = version === 6 ? "ipv6" : "ipv4";
    try {
      if (prefix === undefined) list.addAddress(address, family);
      else if (/^\d+$/.test(prefix)) list.addSubnet(address, Number(prefix), family);
      else continue;
      added++;
    } catch {
      // prefix out of range: skip the entry
    }
  }
  cached = { raw, list: added ? list : null };
  return cached.list;
}

function isTrustedProxy(list: BlockList, ip: string): boolean {
  const version = isIP(ip);
  return version ? list.check(ip, version === 6 ? "ipv6" : "ipv4") : false;
}

/** One header value -> the visitor address, or null when it cannot be trusted. */
function fromHeader(value: string, proxies: BlockList | null): string | null {
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return null;
  // No proxy list: the right-most entry, which is the one added by the closest proxy.
  if (!proxies) return parts[parts.length - 1];
  // Proxy list: walk from the right and skip our own proxies. Anything further left was typed by the visitor and is never reached.
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!isIP(parts[i])) return null;
    if (!isTrustedProxy(proxies, parts[i])) return parts[i];
  }
  return null;
}

/**
 * Visitor address as seen by the app, used as the key for rate limits.
 * - TRUSTED_IP_HEADER: header name(s), comma separated, tried in order (default "x-forwarded-for").
 *   Name only a header that your host overwrites, e.g. "cf-connecting-ip" (Cloudflare) or "x-real-ip" (nginx/Caddy).
 * - TRUSTED_PROXIES: addresses/ranges of your own proxies (e.g. "10.0.0.0/8"). For x-forwarded-for chains they are skipped from the right,
 *   so the first address that is not yours is the visitor.
 * Same two settings (and rules) as Better Auth in lib/auth.ts, so sign-in limits and app limits agree.
 */
export function clientIp(headers: Headers): string {
  const names = splitList(process.env.TRUSTED_IP_HEADER || "x-forwarded-for").map((name) => name.toLowerCase());
  const proxies = trustedProxyList();
  for (const name of names) {
    const raw = headers.get(name);
    const ip = raw ? fromHeader(raw, proxies) : null;
    if (ip) return ip.slice(0, 64); // keys stay short even if a header is garbage
  }
  return "unknown";
}
