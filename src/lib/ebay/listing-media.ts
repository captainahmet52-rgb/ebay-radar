// eBay ilanı için AI görseller (SharkAPI) — ürün başına BİR KEZ.
//
//   main         — kapak: saf beyaz zemin, YAZISIZ (eBay kapakta yazıyı en sıkı denetler)
//   info1..info6 — satan ilanlardaki gibi başlık + simge + kullanım sahnesi; yazılar yalnız
//                  ürünün gerçek bilgisinden gelir (image-plan.ts)
//   lifestyle, detail — yazısız yedekler: bilgi az olup 3'ten az sahne çıkarsa eklenir
//                  (eski kayıtlardaki 3'lü set de bu türlerle okunur)
//
// SharkAPI asenkron: iş açılır, dakikalar sonra biter. Bu modül BEKLEMEZ;
// advanceEbayImages her çağrıldığında durumu bir adım ilerletir ve
//   ready     → görseller hazır (ilan bunlarla çıkar)
//   pending   → hâlâ üretiliyor (çağıran ilanı birkaç dk sonra yeniden dener)
//   ai_failed → plan ya da kontrol yapay zekâsı çalışmadı (görsel parası harcanmaz, sonra denenir)
//   failed / unavailable → kapak üretilemedi / kurulum eksik
// döner. Eşzamanlı iki yayın aynı ürün için iki kez para harcamasın diye iş
// açma hakkı DB'de koşullu güncellemeyle "kapılır" (updateMany where status=null).
//
// Biten görseller yayından önce kontrol edilir (image-check.ts): yazısı ya da ürünü yanlış
// olan bir kez yeniden üretilir, yine yanlışsa ilana girmez.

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
import {
  MIN_SCENES,
  PRODUCT_FIDELITY,
  buildInfoPrompt,
  generateImagePlan,
  sceneTexts,
  type ImagePlan,
} from "@/lib/ebay/image-plan";
import { checkImages } from "@/lib/ebay/image-check";

/** Yazısız türler; kapak yalnız bunlardan olur. */
export const PLAIN_KINDS = ["main", "lifestyle", "detail"] as const;
export type PlainKind = (typeof PLAIN_KINDS)[number];
const INFO_KINDS = ["info1", "info2", "info3", "info4", "info5", "info6"] as const;
/** İlandaki sıra. */
export const IMAGE_KINDS = ["main", ...INFO_KINDS, "lifestyle", "detail"] as const;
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
  /** Yazılı görselin prompt'u; yeniden denemede plan tekrar yapılmasın diye saklanır. */
  prompt: string | null;
  /** Görselde olması gereken yazılar (boş = yazısız). */
  texts: string[];
  /** Kontrolden geçti mi? */
  checked: boolean;
}

export type MediaResult =
  | { state: "ready"; urls: string[] }
  | { state: "pending" }
  | { state: "ai_failed"; reason: string }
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
  PRODUCT_FIDELITY +
  "Do NOT add any text, captions, logos, watermarks, badges, stickers, price tags or borders. " +
  "Photorealistic, sharp focus, true-to-life colors, square 1:1 composition.";

/** Yazısız görsel türüne göre SharkAPI prompt'u (saf). */
export function buildImagePrompt(kind: PlainKind, title: string): string {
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

function newJob(kind: ImageKind, prompt: string | null = null, texts: string[] = []): ImageJob {
  return { kind, jobId: null, status: "new", imageUrl: null, attempts: 0, error: null, prompt, texts, checked: false };
}

/** Yazısız 3'lü set (eski kayıtların biçimi). */
export function initialJobs(): ImageJob[] {
  return PLAIN_KINDS.map((kind) => newJob(kind));
}

/** Kapak + sahne başına bir yazılı görsel; sahne azsa yazısız yedekler de eklenir (saf). */
export function jobsFromPlan(plan: ImagePlan, title: string): ImageJob[] {
  const name = promptTitle(title);
  const infos = plan.scenes
    .slice(0, INFO_KINDS.length)
    .map((s, i) => newJob(INFO_KINDS[i], buildInfoPrompt(s, plan.accent, name), sceneTexts(s)));
  const spares = infos.length < MIN_SCENES ? [newJob("lifestyle"), newJob("detail")] : [];
  return [newJob("main"), ...infos, ...spares];
}

function readJob(raw: Partial<ImageJob>): ImageJob {
  return {
    kind: raw.kind as ImageKind,
    jobId: typeof raw.jobId === "string" ? raw.jobId : null,
    status: (raw.status ?? "new") as ImageJob["status"],
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : null,
    attempts: typeof raw.attempts === "number" ? raw.attempts : 0,
    error: typeof raw.error === "string" ? raw.error : null,
    prompt: typeof raw.prompt === "string" ? raw.prompt : null,
    texts: Array.isArray(raw.texts) ? raw.texts.filter((t): t is string => typeof t === "string") : [],
    checked: raw.checked === true,
  };
}

export function readJobs(value: unknown): ImageJob[] {
  const rows = Array.isArray(value) ? (value as (Partial<ImageJob> | null)[]) : [];
  const jobs = IMAGE_KINDS.flatMap((kind) => {
    const raw = rows.find((r) => r?.kind === kind);
    return raw ? [readJob(raw)] : [];
  });
  return jobs.length > 0 ? jobs : initialJobs();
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

function isTimedOut(startedAt: Date | null, now: Date): boolean {
  return startedAt !== null && now.getTime() - startedAt.getTime() > MEDIA_TIMEOUT_MS;
}

/**
 * İşlerin toplu sonucunu verir (saf): hepsi oturduysa ya da süre dolduysa biten görseller
 * sırayla → ready; yazısız görsel yoksa failed (yazılı görsel kapak olamaz); yoksa pending.
 */
export function summarizeJobs(jobs: ImageJob[], startedAt: Date | null, now: Date): MediaResult {
  const timedOut = isTimedOut(startedAt, now);
  if (!timedOut && !jobs.every(isSettled)) return { state: "pending" };
  const done = IMAGE_KINDS.flatMap((k) => jobs.filter((j) => j.kind === k && j.status === "done" && j.imageUrl));
  const cover = done.find((j) => (PLAIN_KINDS as readonly string[]).includes(j.kind));
  if (cover) {
    return { state: "ready", urls: [cover, ...done.filter((j) => j !== cover)].map((j) => j.imageUrl as string) };
  }
  const reasons = jobs.map((j) => j.error).filter(Boolean).join("; ");
  return { state: "failed", reason: reasons || (timedOut ? "SharkAPI 2 saatte bitmedi" : "kapak görseli üretilemedi") };
}

async function submit(job: ImageJob, productId: string, title: string, sourceUrl: string): Promise<ImageJob> {
  const attempt = job.attempts + 1;
  try {
    const created = await createJob({
      prompt: job.prompt ?? buildImagePrompt(job.kind as PlainKind, title),
      imageUrl: sourceUrl,
      clientRef: `ebay:${productId}:${job.kind}:${attempt}`,
    });
    return { ...job, jobId: created.id, status: created.status, imageUrl: created.image_url, attempts: attempt, error: null, checked: false };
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
 * Biten ama kontrol edilmemiş görselleri denetler. Yanlış çıkan "failed" olur: hakkı varsa
 * yeniden üretilir, yoksa ilana girmez. Kontrol yapılamazsa fırlatır.
 */
async function verifyJobs(jobs: ImageJob[], sourceUrl: string): Promise<ImageJob[]> {
  const waiting = jobs.filter((j) => j.status === "done" && j.imageUrl && !j.checked);
  if (waiting.length === 0) return jobs;
  const results = await checkImages(sourceUrl, waiting.map((j) => ({ url: j.imageUrl as string, texts: j.texts })));
  return jobs.map((job) => {
    const i = waiting.indexOf(job);
    if (i === -1) return job;
    if (results[i].ok) return { ...job, checked: true };
    return { ...job, status: "failed", imageUrl: null, error: `kontrol: ${results[i].reason}`.slice(0, 200) };
  });
}

function step(job: ImageJob, productId: string, title: string, sourceUrl: string): Promise<ImageJob> {
  if (needsSubmit(job)) return submit(job, productId, title, sourceUrl);
  if (job.jobId && !isFinalStatus(job.status)) return poll(job);
  return Promise.resolve(job);
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** İşleri bir adım ilerletir, hepsi bitince kontrol eder ve kaydeder. */
async function advanceJobs(
  productId: string,
  current: ImageJob[],
  ctx: { title: string; sourceUrl: string; startedAt: Date | null }
): Promise<MediaResult> {
  let jobs = await Promise.all(current.map((j) => step(j, productId, ctx.title, ctx.sourceUrl)));
  let result: MediaResult;
  if (jobs.every(isSettled) || isTimedOut(ctx.startedAt, new Date())) {
    try {
      jobs = await verifyJobs(jobs, ctx.sourceUrl);
      result = summarizeJobs(jobs, ctx.startedAt, new Date());
    } catch (err) {
      result = { state: "ai_failed", reason: errorText(err) };
    }
  } else {
    result = { state: "pending" };
  }
  await prisma.product.update({
    where: { id: productId },
    data: {
      ebayImageJobs: jobs as unknown as object,
      ...(result.state === "ready" ? { ebayImageStatus: "ready", ebayImageUrls: result.urls, ebayImageError: null } : {}),
      ...(result.state === "failed" ? { ebayImageStatus: "failed", ebayImageError: result.reason.slice(0, 500) } : {}),
    },
  });
  return result;
}

/**
 * Ürünün eBay görsellerini bir adım ilerletir. Asla fırlatmaz (DB hatası hariç).
 * `language`: görsellerdeki yazıların dili.
 */
export async function advanceEbayImages(productId: string, language: "en" | "de" = "en"): Promise<MediaResult> {
  const product = await prisma.product.findUnique({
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

  const details = readStoredDetails(product.amazonDetails);
  const sourceUrl = details?.images[0] ?? product.imageUrl;
  if (!sourceUrl) return { state: "unavailable", reason: "referans görsel yok" };
  const title = product.title ?? "product";
  if (product.ebayImageStatus) {
    return advanceJobs(productId, readJobs(product.ebayImageJobs), { title, sourceUrl, startedAt: product.ebayImageStartedAt });
  }

  // Plan, iş açma hakkından ÖNCE yapılır: yarıda kalırsa ürün kilitli kalmaz
  let jobs: ImageJob[];
  try {
    jobs = jobsFromPlan(await generateImagePlan({ title, details, language }), title);
  } catch (err) {
    return { state: "ai_failed", reason: errorText(err) };
  }
  // İş açma hakkını kap — aynı anda ikinci yayın ikinci kez ödeme yapmasın
  const startedAt = new Date();
  const claimed = await prisma.product.updateMany({
    where: { id: productId, ebayImageStatus: null },
    data: {
      ebayImageStatus: "processing",
      ebayImageStartedAt: startedAt,
      ebayImageJobs: jobs as unknown as object,
      ebayImageError: null,
    },
  });
  if (claimed.count === 0) return { state: "pending" };
  return advanceJobs(productId, jobs, { title, sourceUrl, startedAt });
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
