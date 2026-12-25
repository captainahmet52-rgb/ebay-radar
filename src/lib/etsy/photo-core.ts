// Etsy "fotoğraftan ürün" — saf kurallar (test edilir, DB/ağ yok).
//
//  - Etsy metin kuralları: başlık ≤140, tam 13 etiket, etiket ≤20 karakter ve yalnız
//    harf/rakam/boşluk/-/'; açıklama düz metin.
//  - Pakete göre 4 veya 9 ortam görseli (SharkAPI): ürün aynı kalır.
//  - Görsel işlerinin durum makinesi; orijinal fotoğrafla toplam 5 veya 10 görsel.

import { RISKY_CLAIMS, extractJson } from "@/lib/shopify/product-copy";
import type { SharkJobStatus } from "@/lib/sharkapi";

export const ETSY_TITLE_MAX = 140;
export const ETSY_TAG_COUNT = 13;
export const ETSY_TAG_MAX = 20;
export const DESCRIPTION_MAX = 4000;
export const NOTE_MAX = 300;

/** Kullanıcı fotoğrafı: OpenAI vision akışına gönderilen görsel sınırı 5 MB. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_MIN_BYTES = 5 * 1024;
/** Kullanıcı başına günlük güvenlik limiti; paket dönemi limiti ayrıca uygulanır. */
export const DAILY_PHOTO_PRODUCT_LIMIT = 30;

export const SCENE_COUNT = 4;
export const MAX_SCENE_ATTEMPTS = 2;
export const SCENE_TIMEOUT_MS = 2 * 60 * 60 * 1000;
export const MAX_COPY_ATTEMPTS = 3;
// Kısa metin işi; düşünme token'ı çıktı sınırını yer.
export const ETSY_TEXT_MODEL = { model: "gpt-6-luna", reasoning_effort: "none" } as const;

export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

/** Dosyanın gerçek türü (uzantıya/başlığa güvenilmez — imza baytları). */
export function sniffImageMime(buf: Uint8Array): ImageMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (
    buf.length >= 12 &&
    String.fromCharCode(...buf.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...buf.slice(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function extOf(mime: ImageMime): string {
  return mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
}

// ── Metin ────────────────────────────────────────────────────────────────────

export interface EtsyCopy {
  title: string;
  description: string;
  tags: string[];
}

/** eRank'te iyi çıkan kelimeler için ek satır; kelime yoksa boş (istem değişmez). */
export function keywordHint(keywords: readonly string[] = []): string {
  if (!keywords.length) return "";
  return `\nSearch keywords with good Etsy demand (use ONLY those that truly fit this exact product, ignore the rest): ${keywords.slice(0, 25).join(", ")}.`;
}

export function buildEtsyCopyPrompt(note: string | null, keywords: readonly string[] = []): string {
  return [
    "You are an expert Etsy SEO copywriter. The photo shows a seller's OWN product.",
    note ? `Seller's note about the product: """${note.slice(0, NOTE_MAX)}"""` : "The seller gave no note; describe only what you can see.",
    "",
    "Write an English Etsy listing for EXACTLY this product:",
    `- title: max ${ETSY_TITLE_MAX} characters, the most searched words first, natural (no keyword stuffing, no ALL CAPS, no emojis).`,
    "- description: plain text (no HTML, no markdown), a short engaging opening, then key features as lines starting with \"• \", then details (material, size, care) ONLY if visible in the photo or given in the note.",
    `- tags: EXACTLY ${ETSY_TAG_COUNT} different search phrases, each max ${ETSY_TAG_MAX} characters, only letters, numbers and spaces, lowercase, buyer search terms (gift ideas, style, occasion, recipient, material).`,
    "",
    "Rules: do not invent features you cannot see or were not told; do not claim handmade, vintage, organic or a brand unless the note says so;",
    "no shipping or delivery promises, no medical or health claims, no other marketplace names.",
    'Return ONLY JSON: {"title":"...","description":"...","tags":["...", "..."]}',
  ].join("\n") + keywordHint(keywords);
}

const TITLE_FORBIDDEN = /[$^`\\{}<>|~*#@]/g;

export function normalizeTag(raw: string): string | null {
  const t = raw
    .toLowerCase()
    .replace(/[^a-z0-9 '\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length < 2 || t.length > ETSY_TAG_MAX) return null;
  return t;
}

/** Tekrarsız, kurala uyan etiketler; ilk 13. */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const r of raw) {
    const t = typeof r === "string" ? normalizeTag(r) : null;
    if (t && !out.includes(t)) out.push(t);
    if (out.length === ETSY_TAG_COUNT) break;
  }
  return out;
}

function cleanTitle(raw: string): string {
  const t = raw.replace(TITLE_FORBIDDEN, " ").replace(/\s+/g, " ").trim();
  if (t.length <= ETSY_TITLE_MAX) return t;
  const cut = t.slice(0, ETSY_TITLE_MAX);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[\s,|\-]+$/, "");
}

function cleanDescription(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, DESCRIPTION_MAX);
}

/** Model yanıtını doğrular; kurala uymazsa fırlatır (çağıran tekrar dener). */
export function parseEtsyCopy(text: string): EtsyCopy {
  const raw = JSON.parse(extractJson(text)) as { title?: unknown; description?: unknown; tags?: unknown };
  const title = cleanTitle(String(raw.title ?? ""));
  const description = cleanDescription(String(raw.description ?? ""));
  const tags = normalizeTags(raw.tags);
  if (title.length < 15) throw new Error("Başlık çok kısa");
  if (description.length < 80) throw new Error("Açıklama çok kısa");
  if (tags.length !== ETSY_TAG_COUNT) throw new Error(`Etiket sayısı ${tags.length}, ${ETSY_TAG_COUNT} olmalı`);
  const risky = [title, description, ...tags].join("\n").match(RISKY_CLAIMS)?.[0];
  if (risky) throw new Error(`Riskli vaat içeriyor: "${risky}"`);
  return { title, description, tags };
}

// ── Ortam görselleri ─────────────────────────────────────────────────────────

const SCENES = [
  "a warm, styled home interior that suits this product (for example on a wooden table, shelf or sofa), soft natural window light",
  "a natural lifestyle moment where the product is being used, worn or displayed the way a real customer would, realistic and inviting",
  "a bright, minimal tabletop scene with a few tasteful props that match the product (gift-ready feel), soft shadows, clean background",
  "a neutral studio close-up that clearly shows the product's real material and texture",
  "a simple gift presentation with the product unobstructed and accurately sized",
  "a bright shelf or desk scene with natural daylight and minimal props",
  "a complementary color backdrop with the actual product shape kept unchanged",
  "a realistic in-use setting that shows the item's practical scale",
  "a seasonal lifestyle background without changing any product detail",
] as const;

export function buildScenePrompt(scene: number, title: string): string {
  const setting = SCENES[scene] ?? SCENES[0];
  return [
    `Professional Etsy product photo of the EXACT product in the reference image: ${title.slice(0, 200)}.`,
    `Place it in ${setting}.`,
    "The product must stay IDENTICAL to the reference: same shape, colors, pattern, texture, materials, proportions and every detail.",
    "Do not redesign, recolor, add or remove any part of the product. Only the surroundings change.",
    "No text, no logos, no watermarks, no extra copies of the product. Photorealistic, sharp focus on the product, square composition.",
  ].join(" ");
}

export interface SceneJob {
  scene: number;
  jobId: string | null;
  status: SharkJobStatus | "new";
  imageUrl: string | null;
  attempts: number;
  error: string | null;
}

export function initialScenes(count = SCENE_COUNT): SceneJob[] {
  if (count < 3 || count > SCENES.length) throw new Error("Geçersiz Etsy görsel sayısı");
  return Array.from({ length: count }, (_, scene) => ({
    scene,
    jobId: null,
    status: "new" as const,
    imageUrl: null,
    attempts: 0,
    error: null,
  }));
}

const STATUSES = new Set(["new", "queued", "processing", "done", "failed", "expired"]);

/** DB'deki JSON'u güvenle okur; eksik sahneler sıfırdan başlar. */
export function readScenes(raw: unknown): SceneJob[] {
  const list = Array.isArray(raw) ? raw : [];
  const count = list.length >= 3 && list.length <= SCENES.length ? list.length : SCENE_COUNT;
  return initialScenes(count).map((fresh) => {
    const r = list.find((x) => x && typeof x === "object" && (x as { scene?: unknown }).scene === fresh.scene) as
      | Record<string, unknown>
      | undefined;
    if (!r) return fresh;
    return {
      scene: fresh.scene,
      jobId: typeof r.jobId === "string" ? r.jobId : null,
      status: typeof r.status === "string" && STATUSES.has(r.status) ? (r.status as SceneJob["status"]) : "new",
      imageUrl: typeof r.imageUrl === "string" ? r.imageUrl : null,
      attempts: typeof r.attempts === "number" ? r.attempts : 0,
      error: typeof r.error === "string" ? r.error : null,
    };
  });
}

export function sceneNeedsSubmit(job: SceneJob): boolean {
  const retryable = job.status === "new" || job.status === "failed" || job.status === "expired";
  return retryable && job.attempts < MAX_SCENE_ATTEMPTS;
}

export type ScenesResult =
  | { state: "ready"; urls: string[] }
  | { state: "pending" }
  | { state: "failed"; reason: string };

/** Seçilen paketteki sahnelerin hepsi bitmeden ürün yükleme kuyruğuna girmez. */
export function summarizeScenes(jobs: SceneJob[], startedAt: Date, now: Date): ScenesResult {
  if (jobs.every((j) => j.status === "done" && j.imageUrl)) {
    return { state: "ready", urls: jobs.map((j) => j.imageUrl as string) };
  }
  const exhausted = jobs.find((j) => (j.status === "failed" || j.status === "expired") && j.attempts >= MAX_SCENE_ATTEMPTS);
  if (exhausted) return { state: "failed", reason: exhausted.error ?? "ortam görseli üretilemedi" };
  if (now.getTime() - startedAt.getTime() > SCENE_TIMEOUT_MS) {
    return { state: "failed", reason: "görseller 2 saatte bitmedi" };
  }
  return { state: "pending" };
}
