// eBay ilanı için 3 AI görsel (SharkAPI) — ürün başına BİR KEZ.
//
//   1) main      — saf beyaz zemin, ürün ortada (eBay ana görsel kuralı)
//   2) lifestyle — ürün doğal kullanım ortamında
//   3) detail    — yakın çekim, malzeme/yapı detayı
//
// SharkAPI asenkron: iş açılır, dakikalar sonra biter. Bu modül BEKLEMEZ;
// advanceEbayImages her çağrıldığında durumu bir adım ilerletir ve
//   ready   → görseller hazır (ilan bunlarla çıkar)
//   pending → hâlâ üretiliyor (çağıran ilanı birkaç dk sonra yeniden dener)
//   failed / unavailable → orijinal Amazon görsellerine düşülür (ilan DURMAZ)
// döner. Eşzamanlı iki yayın aynı ürün için iki kez para harcamasın diye iş
// açma hakkı DB'de koşullu güncellemeyle "kapılır" (updateMany where status=null).
//
// eBay kuralı: görsel ürünü OLDUĞU GİBİ göstermeli (renk/parça farkı → "ürün
// tarif edildiği gibi değil" iadesi). Prompt'lar bu yüzden "birebir aynı ürün,
// ekleme/çıkarma yok, yazı/logo yok" diye sıkı yazıldı.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readStoredDetails } from "@/lib/amazon-details";
import {
  createJob,
  getJob,
  isFinalStatus,
  isSharkApiConfigured,
  SharkApiError,
  type SharkJobStatus,
} from "@/lib/sharkapi";

export const IMAGE_KINDS = ["main", "lifestyle", "detail"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

/** Bir görsel en fazla kaç kez denenir (failed/expired sonrası yeniden iş). */
export const MAX_ATTEMPTS = 2;
/** SharkAPI dokümanının önerdiği üst sınır: 2 saatte bitmeyen iş bırakılır. */
export const MEDIA_TIMEOUT_MS = 2 * 60 * 60 * 1000;

export interface ImageJob {
  kind: ImageKind;
  jobId: string | null;
  // "new" = henüz gönderilmedi; diğerleri SharkAPI durumları
  status: SharkJobStatus | "new";
  imageUrl: string | null;
  attempts: number;
  error: string | null;
}

export type MediaResult =
  | { state: "ready"; urls: string[] }
  | { state: "pending" }
  | { state: "failed"; reason: string }
  | { state: "unavailable"; reason: string };

const TITLE_IN_PROMPT_MAX = 200;

function promptTitle(title: string): string {
  return title
    .replace(/\b(amazon|amazon's|prime)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TITLE_IN_PROMPT_MAX);
}

const FIDELITY =
  "The product must be IDENTICAL to the reference image: same shape, proportions, colors, materials, " +
  "buttons, ports, patterns and every visible detail. Do NOT add or remove parts, accessories or variants. " +
  "Do NOT add any text, captions, logos, watermarks, badges, stickers, price tags or borders. " +
  "Photorealistic, sharp focus, true-to-life colors, square 1:1 composition.";

/** Görsel türüne göre SharkAPI prompt'u (saf). */
export function buildImagePrompt(kind: ImageKind, title: string): string {
  const name = promptTitle(title);
  switch (kind) {
    case "main":
      return (
        `Professional e-commerce product photo of exactly the product shown in the reference image (${name}). ` +
        "Pure white background (#FFFFFF), product centered and filling about 85% of the frame, " +
        "soft natural shadow under the product, studio lighting, no props, no hands, no people. " +
        FIDELITY
      );
    case "lifestyle":
      return (
        `Realistic lifestyle photo of exactly the product shown in the reference image (${name}) ` +
        "in a natural, fitting everyday setting where it is typically used. The product is the clear main " +
        "subject, fully visible and in focus; the background is tasteful and slightly blurred, natural daylight. " +
        FIDELITY
      );
    case "detail":
      return (
        `Close-up detail photo of exactly the product shown in the reference image (${name}), ` +
        "highlighting its build quality, material texture and most important feature from a flattering angle, " +
        "on a clean light-grey studio background with soft lighting. " +
        FIDELITY
      );
  }
}

export function initialJobs(): ImageJob[] {
  return IMAGE_KINDS.map((kind) => ({
    kind,
    jobId: null,
    status: "new",
    imageUrl: null,
    attempts: 0,
    error: null,
  }));
}

export function readJobs(value: unknown): ImageJob[] {
  if (!Array.isArray(value)) return initialJobs();
  const byKind = new Map<string, ImageJob>();
  for (const raw of value as Partial<ImageJob>[]) {
    if (!raw || !IMAGE_KINDS.includes(raw.kind as ImageKind)) continue;
    byKind.set(raw.kind as string, {
      kind: raw.kind as ImageKind,
      jobId: typeof raw.jobId === "string" ? raw.jobId : null,
      status: (raw.status ?? "new") as ImageJob["status"],
      imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : null,
      attempts: typeof raw.attempts === "number" ? raw.attempts : 0,
      error: typeof raw.error === "string" ? raw.error : null,
    });
  }
  return IMAGE_KINDS.map((k) => byKind.get(k) ?? initialJobs().find((j) => j.kind === k)!);
}

/** Bu iş için yeni bir SharkAPI işi açılmalı mı? */
export function needsSubmit(job: ImageJob): boolean {
  if (job.status === "new") return job.attempts < MAX_ATTEMPTS;
  return (job.status === "failed" || job.status === "expired") && job.attempts < MAX_ATTEMPTS;
}

/** İş artık değişmeyecek mi? (bitti ya da deneme hakkı tükendi) */
export function isSettled(job: ImageJob): boolean {
  if (job.status === "done") return true;
  return !needsSubmit(job) && (job.status === "failed" || job.status === "expired" || job.status === "new");
}

/**
 * İşlerin toplu sonucunu verir (saf): hepsi oturduysa ya da süre dolduysa
 * biten görseller (sırayla) → ready; hiç görsel yoksa failed; yoksa pending.
 */
export function summarizeJobs(jobs: ImageJob[], startedAt: Date | null, now: Date): MediaResult {
  const timedOut = startedAt !== null && now.getTime() - startedAt.getTime() > MEDIA_TIMEOUT_MS;
  if (!timedOut && !jobs.every(isSettled)) return { state: "pending" };
  const urls = IMAGE_KINDS.map((k) => jobs.find((j) => j.kind === k))
    .filter((j): j is ImageJob => Boolean(j && j.status === "done" && j.imageUrl))
    .map((j) => j.imageUrl as string);
  if (urls.length > 0) return { state: "ready", urls };
  const reasons = jobs.map((j) => j.error).filter(Boolean).join("; ");
  return { state: "failed", reason: timedOut ? "SharkAPI 2 saatte bitmedi" : reasons || "görsel üretilemedi" };
}

async function submit(job: ImageJob, productId: string, title: string, sourceUrl: string): Promise<ImageJob> {
  const attempt = job.attempts + 1;
  try {
    const created = await createJob({
      prompt: buildImagePrompt(job.kind, title),
      imageUrl: sourceUrl,
      clientRef: `ebay:${productId}:${job.kind}:${attempt}`,
    });
    return { ...job, jobId: created.id, status: created.status, imageUrl: created.image_url, attempts: attempt, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Geçici hata (limit/sunucu): deneme hakkı yanmaz, sonraki turda yeniden
    if (err instanceof SharkApiError && err.isTemporary) return { ...job, error: msg };
    // Kalıcı hata (geçersiz görsel / yetki): bu görselden vazgeç
    return { ...job, status: "failed", attempts: MAX_ATTEMPTS, error: msg };
  }
}

async function poll(job: ImageJob): Promise<ImageJob> {
  if (!job.jobId) return job;
  try {
    const j = await getJob(job.jobId);
    return { ...job, status: j.status, imageUrl: j.image_url, error: j.status === "done" ? null : j.error ?? job.error };
  } catch (err) {
    if (err instanceof SharkApiError && err.status === 404) {
      return { ...job, status: "expired", error: "SharkAPI işi bulunamadı" };
    }
    return { ...job, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Ürünün eBay görsellerini bir adım ilerletir. Asla fırlatmaz (DB hatası hariç);
 * failed/unavailable durumunda çağıran orijinal görsele düşer.
 */
export async function advanceEbayImages(productId: string): Promise<MediaResult> {
  let product = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      title: true,
      imageUrl: true,
      amazonDetails: true,
      ebayImageUrls: true,
      ebayImageStatus: true,
      ebayImageError: true,
      ebayImageJobs: true,
      ebayImageStartedAt: true,
    },
  });
  if (!product) return { state: "unavailable", reason: "ürün yok" };

  if (product.ebayImageStatus === "ready" && product.ebayImageUrls.length > 0) {
    return { state: "ready", urls: product.ebayImageUrls };
  }
  if (product.ebayImageStatus === "failed") {
    return { state: "failed", reason: product.ebayImageError ?? "görsel üretilemedi" };
  }
  if (!isSharkApiConfigured()) return { state: "unavailable", reason: "SHARKAPI_KEY tanımlı değil" };

  const sourceUrl = readStoredDetails(product.amazonDetails)?.images[0] ?? product.imageUrl;
  if (!sourceUrl) return { state: "unavailable", reason: "referans görsel yok" };
  const title = product.title ?? "product";

  if (!product.ebayImageStatus) {
    // İş açma hakkını kap — aynı anda ikinci yayın ikinci kez ödeme yapmasın
    const claimed = await prisma.product.updateMany({
      where: { id: productId, ebayImageStatus: null },
      data: {
        ebayImageStatus: "processing",
        ebayImageStartedAt: new Date(),
        ebayImageJobs: initialJobs() as unknown as object,
        ebayImageError: null,
      },
    });
    if (claimed.count === 0) return { state: "pending" };
    product = { ...product, ebayImageStatus: "processing", ebayImageStartedAt: new Date(), ebayImageJobs: initialJobs() as unknown as object };
  }

  const current = readJobs(product.ebayImageJobs);
  const next: ImageJob[] = [];
  for (const job of current) {
    if (needsSubmit(job)) next.push(await submit(job, productId, title, sourceUrl));
    else if (job.jobId && !isFinalStatus(job.status)) next.push(await poll(job));
    else next.push(job);
  }

  const result = summarizeJobs(next, product.ebayImageStartedAt, new Date());
  await prisma.product.update({
    where: { id: productId },
    data: {
      ebayImageJobs: next as unknown as object,
      ...(result.state === "ready" ? { ebayImageStatus: "ready", ebayImageUrls: result.urls, ebayImageError: null } : {}),
      ...(result.state === "failed" ? { ebayImageStatus: "failed", ebayImageError: result.reason.slice(0, 500) } : {}),
    },
  });
  return result;
}

/** Admin/kullanıcı "görselleri yeniden üret" dediğinde: durumu sıfırlar. */
export async function resetEbayImages(productId: string): Promise<void> {
  await prisma.product.update({
    where: { id: productId },
    data: {
      ebayImageStatus: null,
      ebayImageJobs: Prisma.DbNull,
      ebayImageUrls: [],
      ebayImageError: null,
      ebayImageStartedAt: null,
    },
  });
}
