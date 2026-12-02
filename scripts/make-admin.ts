/** Give an existing user the ADMIN role:  npm run make-admin -- someone@example.com */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !process.env.DATABASE_URL) { console.error("Usage: npm run make-admin -- <email>   (needs DATABASE_URL)"); process.exit(1); }
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
prisma.user.update({ where: { email }, data: { role: "ADMIN" }, select: { email: true, role: true } })
  .then((u) => console.log(`${u.email} is now ${u.role}.`))
  .catch(() => { console.error(`No user with email ${email}.`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
