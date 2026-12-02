import { readLocalMedia } from "@/lib/storage";

export const runtime = "nodejs";

/** Serves uploaded photos kept on local disk (STORAGE_DRIVER=local). Only exact "media/<uuid>.webp" keys are served. */
export async function GET(_request: Request, ctx: { params: Promise<{ key: string[] }> }) {
  const { key } = await ctx.params;
  const data = await readLocalMedia(`media/${key.join("/")}`);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" }
  });
}
