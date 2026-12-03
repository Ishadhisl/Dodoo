/**
 * Change a user's role.
 *   npm run make-admin -- someone@example.com             -> ADMIN   (full access to the admin panel)
 *   npm run make-admin -- someone@example.com MODERATOR   -> MODERATOR (content only: Adoption, Articles, Messages; no orders, money or store settings)
 *   npm run make-admin -- someone@example.com OWNER       -> back to a normal user
 * The person must have signed up first. They sign in normally; the admin panel opens by itself.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const email = process.argv[2]?.trim().toLowerCase();
const role = (process.argv[3] ?? "ADMIN").toUpperCase();
if (!email || !process.env.DATABASE_URL || !["ADMIN", "MODERATOR", "OWNER"].includes(role)) {
  console.error("Usage: npm run make-admin -- <email> [ADMIN|MODERATOR|OWNER]   (needs DATABASE_URL)");
  process.exit(1);
}
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
prisma.user.update({ where: { email }, data: { role: role as "ADMIN" | "MODERATOR" | "OWNER" }, select: { email: true, role: true } })
  .then((u) => console.log(`${u.email} is now ${u.role}.`))
  .catch(() => { console.error(`No user with email ${email}.`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
