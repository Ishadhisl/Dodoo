import { Icon } from "../icons";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy — Dodoo" };

export default function PrivacyPage() {
  return (
    <main className="legal-page" id="home">
      <p><Link href="/"><Icon name="arrow-left" /> Back to Dodoo</Link></p>
      <h1>A little privacy</h1>
      <p><strong>Draft — to be replaced by a reviewed privacy policy before public launch.</strong></p>
      <p>Dodoo stores your account (name, email, hashed password), the pet profiles you create, adoption listings and inquiries, and newsletter confirmations in a PostgreSQL database.</p>
      <p>When you rehome a pet, the mobile number you give is visible only to you and Dodoo staff; it is never shown to visitors. Photos you add to a pet profile or a listing are stored on our server, and a private pet profile is never shown in Adoption.</p>
      <p>When you send an adoption inquiry, your name, email and message are shared with that pet’s caregiver so they can reply to you.</p>
      <p>Health assistant questions are checked on our server for emergency warning signs and are not stored. Photos you pick are not uploaded.</p>
      <p>You can unsubscribe from the newsletter at any time with the link in every email. Contact <a href="mailto:hello@dodoo.pet">hello@dodoo.pet</a> to access or delete your data.</p>
    </main>
  );
}
