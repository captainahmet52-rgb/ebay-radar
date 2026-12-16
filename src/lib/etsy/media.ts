import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { sniffImageMime, type ImageMime } from "@/lib/etsy/photo-core";

const MEDIA_DIR = process.env.ETSY_MEDIA_DIR || path.join(process.cwd(), ".data", "etsy-media");
const MAX_BYTES = 15 * 1024 * 1024;

export function etsyMediaDir(): string { return MEDIA_DIR; }

export async function saveEtsyImage(bytes: Uint8Array): Promise<string> {
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("Görsel boyutu geçersiz");
  const mime: ImageMime | null = sniffImageMime(bytes);
  if (!mime) throw new Error("Geçersiz görsel türü");
  const ext = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
  const filename = `${randomUUID()}.${ext}`;
  await mkdir(MEDIA_DIR, { recursive: true });
  await writeFile(path.join(MEDIA_DIR, filename), bytes, { flag: "wx" });
  const base = process.env.ETSY_MEDIA_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || "https://leanautomation.pro";
  return `${base.replace(/\/$/, "")}/api/etsy/media/${filename}`;
}
