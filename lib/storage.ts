import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { MEDIA_KEY, mediaUrl } from "@/lib/media-url";
import { ImageError, MAX_UPLOAD_BYTES, processImage } from "@/lib/image-pipeline";

/**
 * Where uploaded photos live. STORAGE_DRIVER=local (default) keeps them in ./data/uploads (or LOCAL_UPLOAD_DIR);
 * STORAGE_DRIVER=s3 sends them to an S3-compatible bucket (AWS S3, Cloudflare R2, ...) that serves them at MEDIA_PUBLIC_BASE_URL.
 */
const driver = () => (process.env.STORAGE_DRIVER === "s3" ? "s3" : "local");
const localDir = () => path.resolve(/* turbopackIgnore: true */ process.env.LOCAL_UPLOAD_DIR ?? "./data/uploads");

/**
 * One S3 client for put and delete. The SDK is imported by its plain name on purpose: the bundler and the Docker "standalone" file tracing
 * only include a package they can see, so a variable name here would leave it out of the production image.
 * Works with AWS S3, Cloudflare R2 (S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com, region "auto") and other S3-compatible stores.
 */
async function s3() {
  const { S3_BUCKET, S3_REGION, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE } = process.env;
  if (!S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) throw new Error("S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set.");
  const sdk = await import("@aws-sdk/client-s3");
  const client = new sdk.S3Client({ region: S3_REGION || "auto", endpoint: S3_ENDPOINT || undefined, forcePathStyle: S3_FORCE_PATH_STYLE === "true", credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY } });
  return { sdk, client, bucket: S3_BUCKET };
}

async function s3Put(key: string, data: Buffer) {
  const { sdk, client, bucket } = await s3();
  await client.send(new sdk.PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ContentType: "image/webp", CacheControl: "public, max-age=31536000, immutable" }));
}

/** Stores an already-processed image and returns its key ("media/<uuid>.webp"). */
export async function putMedia(data: Buffer): Promise<string> {
  const key = `media/${randomUUID()}.webp`;
  if (driver() === "s3") await s3Put(key, data);
  else {
    await mkdir(/* turbopackIgnore: true */ localDir(), { recursive: true });
    await writeFile(path.join(/* turbopackIgnore: true */ localDir(), path.basename(key)), data);
  }
  return key;
}

/** Reads a local file for the /media route. Only well-formed keys are accepted, so no path can escape the upload folder. */
export async function readLocalMedia(key: string): Promise<Buffer | null> {
  if (!MEDIA_KEY.test(key)) return null;
  try { return await readFile(path.join(/* turbopackIgnore: true */ localDir(), path.basename(key))); } catch { return null; }
}

/** Validates, re-encodes and stores an uploaded file. Throws ImageError for anything that is not an acceptable photo. */
export async function saveUploadedImage(file: unknown): Promise<{ key: string; url: string }> {
  if (!(file instanceof File)) throw new ImageError("Choose a photo to upload.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ImageError("The photo is too big. Please use one under 5 MB.", 413);
  const data = await processImage(Buffer.from(await file.arrayBuffer()));
  const key = await putMedia(data);
  return { key, url: mediaUrl(key)! };
}

/** Removes a stored photo. Best effort: a missing file (or a failed bucket call) is ignored so a cleanup can never break a request. */
export async function deleteMedia(key: string): Promise<void> {
  if (!MEDIA_KEY.test(key)) return;
  try {
    if (driver() === "s3") {
      const { sdk, client, bucket } = await s3();
      await client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } else {
      await unlink(path.join(/* turbopackIgnore: true */ localDir(), path.basename(key)));
    }
  } catch { /* already gone */ }
}

/** Keys of the photos in a list of stored values that were uploaded to Dodoo (ignores sample/https values). */
export const uploadedKeys = (values: string[]) => values.filter((v) => MEDIA_KEY.test(v));
