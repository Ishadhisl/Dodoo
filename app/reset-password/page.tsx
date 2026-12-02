"use client";
import { Icon } from "@/app/icons";

import { FormEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

function PasswordField({ name, label }: { name: string; label: string }) {
  const [show, setShow] = useState(false);
  const icon = show
    ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a19.8 19.8 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 5c7 0 11 7 11 7a19.9 19.9 0 0 1-3.17 4.19M1 1l22 22" /></svg>
    : <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>;
  return (
    <label>{label}
      <span className="pw-wrap">
        <input name={name} type={show ? "text" : "password"} minLength={8} maxLength={128} required autoComplete="new-password" />
        <button type="button" className="pw-toggle" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={() => setShow(!show)}>{icon}</button>
      </span>
    </label>
  );
}

function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!token) {
      setMessage("This reset link is missing or expired. Request a new one from your account sign-in.");
      return;
    }
    const form = new FormData(formElement);
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    if (password !== confirm) {
      setMessage("Those passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "This reset link may have expired. Request another one.");
      setMessage("Your password has been changed. You can return to Dodoo and sign in.");
      formElement.reset();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the password.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="reset-page"><Link className="brand" href="/"><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 48 48" dangerouslySetInnerHTML={{ __html: '<g fill="#263b28"><ellipse cx="8.5" cy="22" rx="3.8" ry="5" transform="rotate(-22 8.5 22)"/><ellipse cx="16" cy="13" rx="4" ry="5.2" transform="rotate(-10 16 13)"/><ellipse cx="24" cy="10.5" rx="4" ry="5.2"/><ellipse cx="32" cy="13" rx="4" ry="5.2" transform="rotate(10 32 13)"/><ellipse cx="39.5" cy="22" rx="3.8" ry="5" transform="rotate(22 39.5 22)"/><path d="M24 24c-6.5 0-13 8.5-13 14.5 0 4 3 5.8 6.8 4.4 2.2-.8 4-1.4 6.2-1.4s4 .6 6.2 1.4c3.8 1.4 6.8-.4 6.8-4.4 0-6-6.5-14.5-13-14.5Z"/></g>' }} /></span><span>Dodoo<span className="brand-period">.</span></span></Link><section className="reset-card"><div className="eyebrow">A FRESH START <span><Icon name="spark" /></span></div><h1>Choose a new password</h1><p>Use at least 8 characters. Your account stays protected by a secure Dodoo session.</p><form className="modal-form" onSubmit={submit}><PasswordField name="password" label="New password" /><PasswordField name="confirm" label="Confirm new password" /><button className="button button-dark" disabled={busy || !token}>{busy ? "Updating…" : "Update password"} <span><Icon name="arrow" /></span></button></form>{message && <p className="reset-message" role="status">{message}</p>}<Link className="text-link" href="/">Back to Dodoo <span><Icon name="arrow" /></span></Link></section></main>;
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="reset-page"><p>Loading secure reset…</p></main>}><ResetForm /></Suspense>;
}
