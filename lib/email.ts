import nodemailer from "nodemailer";
import { Resend } from "resend";

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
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

  throw new Error("Configure Resend or SMTP before sending account emails.");
}
