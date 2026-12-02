import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export class ImageError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Real file type from the first bytes. The file name and the browser's content-type are never trusted. */
export function sniffImageType(b: Buffer): "jpeg" | "png" | "webp" | null {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/**
 * Accept JPEG, PNG or WebP (max 5 MB), fix rotation, shrink to at most 1600 px on the long side,
 * strip all metadata (EXIF / GPS) and re-encode as WebP. SVG, GIF, executables and anything else are refused.
 */
export async function processImage(input: Buffer): Promise<Buffer> {
  if (input.length === 0) throw new ImageError("The file is empty.");
  if (input.length > MAX_UPLOAD_BYTES) throw new ImageError("The photo is too big. Please use one under 5 MB.", 413);
  if (!sniffImageType(input)) throw new ImageError("Use a JPG, PNG or WebP photo.", 415);
  try {
    return await sharp(input, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch {
    throw new ImageError("That file is not a valid photo.", 415);
  }
}
