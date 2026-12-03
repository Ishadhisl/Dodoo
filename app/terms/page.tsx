import { Icon } from "../icons";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms — Dodoo" };

export default function TermsPage() {
  return (
    <main className="legal-page" id="home">
      <p><Link href="/"><Icon name="arrow-left" /> Back to Dodoo</Link></p>
      <h1>The good-to-know terms</h1>
      <p><strong>Draft — to be replaced by reviewed terms before public launch.</strong></p>
      <h2>Health guidance</h2>
      <p>The Dodoo health guide gives general information only. It is not a diagnosis and does not replace a veterinarian. In an emergency, contact a vet immediately.</p>
      <h2>Adoption</h2>
      <p>Dodoo connects caregivers and adopters. Listings are reviewed before they are published, but you are responsible for meeting the pet and the caregiver safely before an adoption. Animals may not be sold on Dodoo: adoption is free, and listings that ask for money are removed.</p>
      <h2 id="orders">Orders &amp; returns</h2>
      <p>Online checkout is not enabled yet, so no orders can be placed and no payment details are collected.</p>
    </main>
  );
}
