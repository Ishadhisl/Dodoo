import nodemailer from "nodemailer";
import { Resend } from "resend";

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

/** Plain-text twin of an HTML mail (links stay readable as "text (address)"). */
export function htmlToText(html: string) {
  return html
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Only a Google Apps Script web app may be used as the relay (a local test server is allowed outside production). */
function relayUrlAllowed(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "script.google.com") return true;
    return process.env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Mail relay for hosts that block outgoing SMTP (Render free): a tiny Google Apps Script web app (docs/mail-relay.gs) that sends
 * the message from the owner's Gmail over HTTPS. The shared secret travels in the request body and is checked by the script.
 */
async function sendViaRelay(from: string, to: string, subject: string, html: string) {
  const url = process.env.MAIL_RELAY_URL!;
  if (!relayUrlAllowed(url)) {
    console.error("[email] MAIL_RELAY_URL must be the https://script.google.com/macros/s/.../exec address of the web app.");
    throw new Error("The mail relay address is not valid.");
  }
  const name = from.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim();
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: process.env.MAIL_RELAY_SECRET, to, subject, html, text: htmlToText(html), name }),
      signal: AbortSignal.timeout(20_000)
    });
  } catch (error) {
    console.error(`[email] Could not reach the mail relay (${(error as Error).name}).`);
    throw new Error("The mail relay could not be reached.");
  }
  const result = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!response.ok || !result?.ok) {
    // Google answers with an HTML sign-in page (not JSON) when the deployment is not "Execute as: Me, Who has access: Anyone".
    console.error(`[email] The mail relay refused the message (HTTP ${response.status}): ${result?.error ?? "no JSON answer, check the web app deployment settings"}.`);
    throw new Error("The mail relay could not send the message.");
  }
}

export async function sendEmail(to: string, subject: string, html: string) {
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error("EMAIL_FROM must be configured to send account emails.");

  if (process.env.RESEND_API_KEY) {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const result = await resend.emails.send({ from, to, subject, html });
    if (result.error) throw new Error("The email provider could not send the message.");
    return;
  }

  if (process.env.MAIL_RELAY_URL && process.env.MAIL_RELAY_SECRET) {
    await sendViaRelay(from, to, subject, html);
    return;
  }

  if (process.env.MAIL_HOST) {
    const transport = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port: Number(process.env.MAIL_PORT ?? 1025),
      secure: process.env.MAIL_SECURE === "true",
      // A host that blocks outgoing SMTP ports (Render free) would otherwise leave sign-up waiting about 2 minutes.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      ...(process.env.MAIL_USER && process.env.MAIL_PASSWORD
        ? { auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD.replace(/\s+/g, "") } }
        : {})
    });
    try {
      await transport.sendMail({ from, to, subject, html });
    } catch (error) {
      console.error(`[email] SMTP send failed (${(error as { code?: string }).code ?? "error"}). Check MAIL_HOST/MAIL_PORT, and that the host allows outgoing SMTP.`);
      throw error;
    } finally {
      transport.close();
    }
    return;
  }

  throw new Error("Configure Resend, the mail relay or SMTP before sending account emails.");
}
