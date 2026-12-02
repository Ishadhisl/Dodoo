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
      ...(process.env.MAIL_USER && process.env.MAIL_PASSWORD
        ? { auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD.replace(/\s+/g, "") } }
        : {})
    });
    try {
      await transport.sendMail({ from, to, subject, html });
    } finally {
      transport.close();
    }
    return;
  }

  throw new Error("Configure Resend or SMTP before sending account emails.");
}
