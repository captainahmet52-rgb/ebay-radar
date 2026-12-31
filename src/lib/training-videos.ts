// Eğitim videoları için saf yardımcılar ve doğrulama şeması.
// youtubeId sütunu YouTube kimliği veya site video yolu tutar.

import { z } from "zod";

// youtubeId sütunu YouTube kimliği veya site video yolu tutar.

export const TRAINING_PLATFORMS = [
  { key: "genel", label: "Başlangıç" },
  { key: "ebay", label: "eBay" },
  { key: "etsy", label: "Etsy" },
  { key: "amazon", label: "Amazon" },
  { key: "shopify", label: "Shopify" },
] as const;

export type TrainingPlatform = (typeof TRAINING_PLATFORMS)[number]["key"];
export type TrainingPanel = "ebay" | "etsy";
// Genel (Başlangıç) videoları iki panelde de görünür.
export function videosForPanel<T extends { platform: TrainingPlatform }>(videos: T[], panel: TrainingPanel): T[] {
  return videos.filter((video) => video.platform === panel || video.platform === "genel");
}

const PLATFORM_KEYS = TRAINING_PLATFORMS.map((p) => p.key) as [TrainingPlatform, ...TrainingPlatform[]];
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com"]);

export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 500;
export const SORT_MAX = 9999;

/**
 * YouTube linkinden (watch?v=, youtu.be/, shorts/, embed/, live/) ya da çıplak kimlikten
 * 11 karakterlik video kimliğini çıkarır. YouTube dışı adres → null.
 */
export function parseYoutubeId(input: string): string | null {
  const raw = input.trim();
  if (YOUTUBE_ID.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null;
  const candidate =
    url.hostname.endsWith("youtu.be")
      ? url.pathname.split("/")[1]
      : url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/)?.[1];
  return candidate && YOUTUBE_ID.test(candidate) ? candidate : null;
}

export function youtubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
}

export function youtubeThumbUrl(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

export function parseSiteVideoPath(input: string): string | null {
  const path = input.trim();
  return /^\/videos\/egitim\/[a-z0-9-]+\.mp4$/.test(path) ? path : null;
}

export function isSiteVideo(source: string): boolean {
  return parseSiteVideoPath(source) !== null;
}

export function videoThumbUrl(source: string): string {
  const path = parseSiteVideoPath(source);
  return path ? path.replace(/\.mp4$/, ".jpg") : youtubeThumbUrl(source);
}

const fields = {
  title: z.string().trim().min(2).max(TITLE_MAX),
  description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional(),
  platform: z.enum(PLATFORM_KEYS),
  sortOrder: z.number().int().min(0).max(SORT_MAX),
  active: z.boolean(),
};

/** Admin yeni video: link zorunlu, kimliğe çevrilemezse hata. */
export const trainingVideoCreate = z.object({
  ...fields,
  url: z.string().trim().min(5).max(300),
  sortOrder: fields.sortOrder.default(0),
  active: fields.active.default(true),
});

/** Admin güncelleme: hepsi isteğe bağlı. */
export const trainingVideoUpdate = z.object({
  title: fields.title.optional(),
  description: fields.description,
  platform: fields.platform.optional(),
  sortOrder: fields.sortOrder.optional(),
  active: fields.active.optional(),
});
