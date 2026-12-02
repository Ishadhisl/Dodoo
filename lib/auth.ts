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
if (!secret && process.env.NODE_ENV === "production") {
  throw new Error("BETTER_AUTH_SECRET must be configured in production.");
}

export const auth = betterAuth({
  appName: "Dodoo",
  baseURL: process.env.BETTER_AUTH_URL ?? appUrl,
  secret: secret ?? "local-development-only-secret-change-before-deploy-123456",
  trustedOrigins: [appUrl],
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
