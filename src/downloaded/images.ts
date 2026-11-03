import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";

function downloadedImageExtension(data: Buffer): string | null {
  if (data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return "jpg";
  if (data.toString("ascii", 0, 3) === "GIF") return "gif";
  if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export function validatedDownloadedImage(imagesDir: string, filename: string): string | null {
  const filePath = path.join(imagesDir, filename);
  const extension = downloadedImageExtension(fs.readFileSync(filePath));
  if (!extension) { fs.unlinkSync(filePath); return null; }
  const normalized = `${path.parse(filename).name}.${extension}`;
  if (normalized !== filename) fs.renameSync(filePath, path.join(imagesDir, normalized));
  return normalized;
}

export function saveDownloadedImageData(imageData: unknown, imagesDir: string, key: string): string {
  const match = typeof imageData === "string" ? imageData.match(/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!match || match[2]!.length > 20 * 1024 * 1024) throw new Error("Select a PNG, JPEG, WebP or GIF image up to 15 MB");
  const data = Buffer.from(match[2]!, "base64");
  const extension = downloadedImageExtension(data);
  if (!extension) throw new Error("The selected file is not a supported image");
  const filename = createHash("sha256").update(key).digest("hex") + "." + extension;
  fs.writeFileSync(path.join(imagesDir, filename), data);
  return filename;
}
