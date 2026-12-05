import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

const appUrl = process.env.APP_URL ?? "http://localhost:3000";
const secret = process.env.BETTER_AUTH_SECRET;
const MAX_NAME_LENGTH = 80;

// Client IP for rate limiting. Any client can send these headers, so list only a header
// that your host/proxy overwrites (e.g. "cf-connecting-ip", "x-real-ip"), and/or list the
// proxy addresses in TRUSTED_PROXIES so the x-forwarded-for chain is walked safely.
const list = (value?: string) => value?.split(",").map((v) => v.trim()).filter(Boolean);
const ipAddressHeaders = list(process.env.TRUSTED_IP_HEADER) ?? ["x-forwarded-for"];
const trustedProxies = list(process.env.TRUSTED_PROXIES);
// Skipped during `next build` only (a Docker build has no secrets); the running server still refuses to start without it.
if (!secret && process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("BETTER_AUTH_SECRET must be configured in production.");
}
// HTTPS in production: browsers label http pages "Not secure", cookies must be Secure, and PayHere needs a public https notify_url.
// next build also loads this file, so the check is skipped during the build step only. localhost stays allowed for local production builds.
if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
  for (const [name, value] of [["APP_URL", appUrl], ["BETTER_AUTH_URL", process.env.BETTER_AUTH_URL ?? appUrl]] as const) {
    const ok = /^https:\/\//i.test(value) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(value);
    if (!ok) throw new Error(`${name} must start with https:// in production (it is ${value}). Set it to your real https domain, see docs/DEPLOY-HTTPS.md.`);
  }
}

// Origins the browser may use when it talks to the auth API (Better Auth rejects every other Origin with "Invalid origin").
// This stays an explicit allow-list: APP_URL, optional TRUSTED_ORIGINS (comma separated), and, outside production only,
// the local addresses a developer can open the site on. A "*" is never accepted.
const DEV_ORIGINS = ["https://dodoo.local:3000", "http://dodoo.local:3000", "https://localhost:3000", "http://localhost:3000", "https://127.0.0.1:3000", "http://127.0.0.1:3000"];
function toOrigin(value: string): string | null {
  if (value.includes("*")) { console.warn(`[auth] Ignoring trusted origin "${value}": wildcards are not allowed.`); return null; }
  try { return new URL(value).origin; } catch { console.warn(`[auth] Ignoring trusted origin "${value}": not a valid URL.`); return null; }
}
const trustedOrigins = [...new Set(
  [appUrl, ...(list(process.env.TRUSTED_ORIGINS) ?? []), ...(process.env.NODE_ENV === "production" ? [] : DEV_ORIGINS)]
    .map(toOrigin).filter((o): o is string => !!o)
)];

export const auth = betterAuth({
  appName: "Dodoo",
  baseURL: process.env.BETTER_AUTH_URL ?? appUrl,
  secret: secret ?? "local-development-only-secret-change-before-deploy-123456",
  trustedOrigins,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    // Signing in with a new password ends every other session (e.g. a stolen one).
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail(user.email, "Reset your Dodoo password", `<p>Use this secure link to reset your password:</p><p><a href="${url}">Reset password</a></p><p>If you did not request this, you can ignore this message.</p>`);
    }
  },
  emailVerification: {
    sendOnSignUp: true,
    // Trying to sign in with an unverified account sends a new verification link
    // (signing up again with a registered email deliberately sends nothing, so nobody can probe which emails exist).
    sendOnSignIn: true,
    // The link works for 24 hours (default is 1 hour): a mail that lands in the spam folder is often opened later.
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail(user.email, "Verify your Dodoo email", `<p>Welcome to Dodoo! Verify your email to finish creating your account.</p><p><a href="${url}">Verify email address</a></p>`);
    }
  },
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "OWNER", input: false }
    }
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const name = String(user.name ?? "").trim();
          if (!name || name.length > MAX_NAME_LENGTH) {
            throw new APIError("BAD_REQUEST", { message: `Please use a name between 1 and ${MAX_NAME_LENGTH} characters.` });
          }
          return { data: { ...user, name } };
        }
      },
      update: {
        before: async (user) => {
          if (user.name !== undefined && (String(user.name).trim().length === 0 || String(user.name).length > MAX_NAME_LENGTH)) {
            throw new APIError("BAD_REQUEST", { message: `Please use a name between 1 and ${MAX_NAME_LENGTH} characters.` });
          }
          return { data: user };
        }
      }
    }
  },
  advanced: {
    ipAddress: { ipAddressHeaders, ...(trustedProxies ? { trustedProxies } : {}) }
  },
  session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 3600, max: 5 },
      "/forget-password": { window: 3600, max: 3 },
      "/reset-password": { window: 3600, max: 5 }
    }
  }
});
