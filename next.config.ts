import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
// Production pages are served over https: tell browsers to upgrade any stray http sub-request instead of showing mixed-content warnings.
const httpsSite = isProd && /^https:\/\//i.test(process.env.APP_URL ?? "");
// Uploaded photos served from a bucket / CDN (STORAGE_DRIVER=s3) must be allowed in img-src.
const mediaOrigin = (() => { try { return process.env.MEDIA_PUBLIC_BASE_URL ? ` ${new URL(process.env.MEDIA_PUBLIC_BASE_URL).origin}` : ""; } catch { return ""; } })();

// Next.js injects small inline scripts for hydration, so script-src needs 'unsafe-inline'
// (switch to nonces via proxy.ts if you want to tighten this). Dev also needs 'unsafe-eval' for HMR.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://images.unsplash.com https://*.tile.openstreetmap.org${mediaOrigin}`,
  "font-src 'self'",
  `connect-src 'self'${isProd ? "" : " ws: wss:"}`,
  "frame-src https://www.google.com https://maps.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://sandbox.payhere.lk https://www.payhere.lk",
  "object-src 'none'",
  ...(httpsSite ? ["upgrade-insecure-requests"] : [])
].join("; ");

const nextConfig: NextConfig = {
  // QA builds use NEXT_DIST_DIR=.next-qa so they never overwrite the folder of a running dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  output: "standalone",
  turbopack: { root: process.cwd() },
  // Local PayHere sandbox testing uses the registered domain dodoo.local (hosts entry -> 127.0.0.1).
  allowedDevOrigins: ["dodoo.local"],
  async redirects() {
    return [{ source: "/favicon.ico", destination: "/icon.svg", permanent: true }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        // Browsers ignore HSTS over plain http, so this only takes effect on the HTTPS host.
        ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : [])
      ]
    }];
  }
};

export default nextConfig;
