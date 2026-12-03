import { notFound, redirect } from "next/navigation";
import { currentAdmin, currentStaff } from "@/lib/http";

/**
 * Every admin PAGE calls this first, before it reads any data.
 * A layout's notFound() is NOT enough on its own: Next.js renders a layout and its page in parallel, so the page would still run its
 * queries and its numbers would travel in the response of a 404. Checking again here keeps the data on the server.
 */
export async function requireStaff() {
  const staff = await currentStaff();
  if (!staff) notFound();
  return staff;
}

/**
 * Pages about money and store operations. A signed-in MODERATOR is sent to the content pages; anyone who is not staff gets the ordinary 404.
 * The matching API routes check the same rule (currentAdmin), so hiding a link is never the only protection.
 */
export async function requireAdmin() {
  const admin = await currentAdmin();
  if (admin) return admin;
  if (await currentStaff()) redirect("/admin/adoption");
  notFound();
}
