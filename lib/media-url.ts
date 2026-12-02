/**
 * Turns whatever is stored for an image into a URL the browser can load.
 *  - "media/<uuid>.webp"  (an uploaded photo)  -> /media/<uuid>.webp, or MEDIA_PUBLIC_BASE_URL/media/<uuid>.webp when files live in S3/R2
 *  - "https://..."        (older sample photos)  -> unchanged
 *  - anything else                              -> null
 */
export const MEDIA_KEY = /^media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

export function mediaUrl(value?: string | null): string | null {
  if (!value) return null;
  if (/^https:\/\/\S+$/.test(value)) return value;
  if (/^\/samples\/[a-z0-9-]+-(160|650|1200)\.webp$/.test(value)) return value; // bundled sample photos
  if (MEDIA_KEY.test(value)) {
    const base = process.env.MEDIA_PUBLIC_BASE_URL?.replace(/\/+$/, "");
    return base ? `${base}/${value}` : `/${value}`;
  }
  return null;
}

/** First usable URL in a list of stored image values, or null. */
export const firstMediaUrl = (values?: string[] | null) => {
  for (const v of values ?? []) { const url = mediaUrl(v); if (url) return url; }
  return null;
};
