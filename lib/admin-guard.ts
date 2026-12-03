import { notFound } from "next/navigation";
import { currentStaff } from "@/lib/http";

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
