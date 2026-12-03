"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// adminOnly = money and store operations. A MODERATOR only sees the content pages (the server blocks the others as well).
const ITEMS = [
  { href: "/admin", label: "Overview", adminOnly: true },
  { href: "/admin/orders", label: "Orders", adminOnly: true },
  { href: "/admin/products", label: "Products", adminOnly: true },
  { href: "/admin/adoption", label: "Adoption", adminOnly: false },
  { href: "/admin/care-centers", label: "Care centers", adminOnly: true },
  { href: "/admin/holidays", label: "Holidays", adminOnly: true },
  { href: "/admin/articles", label: "Articles", adminOnly: false },
  { href: "/admin/messages", label: "Messages", adminOnly: false },
  { href: "/admin/delivery", label: "Delivery", adminOnly: true }
];

export function AdminNav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  return (
    <nav className="adm-nav" aria-label="Admin sections">
      {ITEMS.filter((i) => isAdmin || !i.adminOnly).map((i) => {
        const current = i.href === "/admin" ? path === "/admin" : path === i.href || path.startsWith(`${i.href}/`);
        return <Link key={i.href} href={i.href} aria-current={current ? "page" : undefined}>{i.label}</Link>;
      })}
    </nav>
  );
}
