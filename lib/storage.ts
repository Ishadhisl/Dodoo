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

async function s3Put(key: string, data: Buffer) {
  const name = "@aws-sdk/client-s3"; // optional dependency: `npm i @aws-sdk/client-s3` when you switch to s3
  const mod = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ name).catch(() => null);
  if (!mod) throw new Error("STORAGE_DRIVER=s3 needs the package @aws-sdk/client-s3 (npm i @aws-sdk/client-s3).");
  const { S3_BUCKET, S3_REGION, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE } = process.env;
  if (!S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) throw new Error("S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set.");
  const client = new mod.S3Client({ region: S3_REGION || "auto", endpoint: S3_ENDPOINT || undefined, forcePathStyle: S3_FORCE_PATH_STYLE === "true", credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY } });
  await client.send(new mod.PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: data, ContentType: "image/webp", CacheControl: "public, max-age=31536000, immutable" }));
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
      const name = "@aws-sdk/client-s3";
      const mod = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ name).catch(() => null);
      const { S3_BUCKET, S3_REGION, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE } = process.env;
      if (!mod || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return;
      const client = new mod.S3Client({ region: S3_REGION || "auto", endpoint: S3_ENDPOINT || undefined, forcePathStyle: S3_FORCE_PATH_STYLE === "true", credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY } });
      await client.send(new mod.DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    } else {
      await unlink(path.join(/* turbopackIgnore: true */ localDir(), path.basename(key)));
    }
  } catch { /* already gone */ }
}

/** Keys of the photos in a list of stored values that were uploaded to Dodoo (ignores sample/https values). */
export const uploadedKeys = (values: string[]) => values.filter((v) => MEDIA_KEY.test(v));
