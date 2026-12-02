import "dotenv/config";
import { defineConfig } from "prisma/config";

// `prisma generate` (run by `npm run build` and the Docker builder stage) never connects to the
// database, so it must not fail when DATABASE_URL is missing. Commands that do connect
// (migrate, studio, seed) still need the real value from .env or the environment.
const BUILD_PLACEHOLDER_URL = "postgresql://placeholder:placeholder@localhost:5432/placeholder";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: { url: process.env.DATABASE_URL || BUILD_PLACEHOLDER_URL }
});
