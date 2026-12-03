import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import "./admin.css";
import { currentStaff } from "@/lib/http";
import { AdminNav } from "./nav";

// The title is only given to staff, so a 404 for anyone else carries no hint that this area exists.
export async function generateMetadata(): Promise<Metadata> {
  const staff = await currentStaff();
  return { robots: { index: false, follow: false }, ...(staff ? { title: "Dodoo admin" } : {}) };
}
export const dynamic = "force-dynamic";

/**
 * Staff only. Anyone else (signed out, a customer) gets the ordinary 404 page, so the page gives no hint that it exists.
 * currentStaff() accepts ADMIN and MODERATOR, the same rule every admin API route uses; each API still checks on the server too.
 */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const staff = await currentStaff();
  if (!staff) notFound();
  return (
    <div className="adm">
      <a className="adm-skip" href="#adm-main">Skip to content</a>
      <aside className="adm-side">
        <Link className="adm-brand" href="/">Dodoo<small>ADMIN</small></Link>
        <AdminNav isAdmin={(staff as { role?: string }).role === "ADMIN"} />
        <div className="adm-user">{staff.name}<br />{(staff as { role?: string }).role === "ADMIN" ? "Admin" : "Moderator"}</div>
      </aside>
      <main className="adm-main" id="adm-main">{children}</main>
    </div>
  );
}
