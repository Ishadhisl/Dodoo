/**
 * Node.js-only start-up checks (kept in its own file so the Edge runtime never sees process.exit).
 * Loading the auth module runs its production safety checks (BETTER_AUTH_SECRET present, APP_URL / BETTER_AUTH_URL are https)
 * when the server starts instead of on the first visitor's request. In production a failed check ends the process
 * (a container is then restarted or reported unhealthy) instead of serving a misconfigured site.
 */
try {
  await import("@/lib/auth");
} catch (error) {
  console.error(`[startup] ${error instanceof Error ? error.message : String(error)}`);
  if (process.env.NODE_ENV === "production") process.exit(1);
  throw error;
}
export {};
