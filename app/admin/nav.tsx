"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/products", label: "Products" },
  { href: "/admin/adoption", label: "Adoption" },
  { href: "/admin/messages", label: "Messages" },
  { href: "/admin/delivery", label: "Delivery" }
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="adm-nav" aria-label="Admin sections">
      {ITEMS.map((i) => {
        const current = i.href === "/admin" ? path === "/admin" : path === i.href || path.startsWith(`${i.href}/`);
        return <Link key={i.href} href={i.href} aria-current={current ? "page" : undefined}>{i.label}</Link>;
      })}
      {/* Articles, care centers and holidays are still managed in the older admin pop-up on the shop page. */}
      <Link href="/#admin">More tools</Link>
    </nav>
  );
}
