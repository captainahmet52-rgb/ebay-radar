// Etsy "fotoğraftan ürün" — kullanıcının kendi ürünü tek fotoğraftan Etsy ilanına.
//
//  1. createPhotoProduct: fotoğraf VPS Etsy medya hacmine (herkese açık URL)
//     yüklenir, kayıt açılır, worker işi kuyruğa girer.
//  2. advancePhotoProduct (worker, ~1 dk arayla): önce AI metin (OpenAI vision, fotoğrafa
//     bakarak başlık + açıklama + 13 etiket), sonra pakete göre 4/9 ortam görseli.
//  3. Hepsi hazır olunca görseller depoya kopyalanır (SharkAPI adresi kalıcı değil),
//     ürün ana PostgreSQL EtsyProduct tablosuna uploadStatus=waiting yazılır → Etsy eklentisi
//     5/10 fotoğrafla (orijinal + ortamlar) yükler. Fiyat kullanıcının girdiği fiyattır.
//
// Yedek yok: AI metin ya da görsel üretilemezse ürün sıraya GİRMEZ, "failed" olur ve
// kullanıcı panelden tekrar dener.

import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { saveEtsyImage } from "@/lib/etsy/media";
import { etsyImageCount } from "@/lib/etsy/plans";
import { etsyQuota } from "@/lib/etsy/quota";
import { ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { createJob, getJob, isFinalStatus, isSharkApiConfigured, SharkApiError } from "@/lib/sharkapi";
import {
  MAX_COPY_ATTEMPTS,
  ETSY_TEXT_MODEL,
  MAX_SCENE_ATTEMPTS,
  PHOTO_MAX_BYTES,
  PHOTO_MIN_BYTES,
  buildEtsyCopyPrompt,
  buildScenePrompt,
  extOf,
  initialScenes,
  parseEtsyCopy,
  readScenes,
  sceneNeedsSubmit,
  sniffImageMime,
  summarizeScenes,
  type EtsyCopy,
  type ImageMime,
  type SceneJob,
} from "@/lib/etsy/photo-core";

const SCENE_DOWNLOAD_MAX_BYTES = 15 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 60_000;

function openAiApiKey(): string {
  return process.env.VITE_OPENAI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
}

export function isPhotoProductConfigured(): boolean {
  return Boolean(openAiApiKey()) && isSharkApiConfigured();
}

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 300);
}

/** VPS Etsy medya hacmine yükler, herkese açık adresi döner. */
async function uploadToStorage(path: string, bytes: Uint8Array, mime: ImageMime): Promise<string> {
  void path;
  void mime;
  return saveEtsyImage(bytes);
}

/** Görseli indirir; boyut ve gerçek tür kontrol edilir. */
export async function downloadImage(url: string, maxBytes: number): Promise<{ bytes: Uint8Array; mime: ImageMime }> {
  if (!/^https:\/\//i.test(url)) throw new Error("Görsel adresi https değil");
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Görsel indirilemedi (HTTP ${res.status})`);
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("Görsel çok büyük");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("Görsel çok büyük");
  const mime = sniffImageMime(bytes);
  if (!mime) throw new Error("Geçersiz görsel dosyası");
  return { bytes, mime };
}

// ── 1. Oluşturma ─────────────────────────────────────────────────────────────

export interface NewPhotoProduct {
  userId: string;
  etsyProfileId: string;
  storeId: string;
  photo: Uint8Array;
  note: string | null;
  price: number;
  sourceKey?: string; // "aliexpress:<productId>" | "1688:<productId>"
}

export type CreateResult = { ok: true; id: string; scheduledAt: string } | { ok: false; error: string; status: number };

export async function createPhotoProduct(input: NewPhotoProduct): Promise<CreateResult> {
  if (input.photo.length < PHOTO_MIN_BYTES || input.photo.length > PHOTO_MAX_BYTES) {
    return { ok: false, error: "Fotoğraf 5 KB ile 5 MB arasında olmalı", status: 400 };
  }
  const mime = sniffImageMime(input.photo);
  if (!mime) return { ok: false, error: "Yalnız JPG, PNG veya WEBP fotoğraf yüklenebilir", status: 400 };

  const store = await prisma.etsyStore.findFirst({
    where: { id: input.storeId, userId: input.userId },
    select: { id: true, category: true, currency: true, status: true, paymentStatus: true, automationActive: true, planExpiresAt: true, plan: true, planPeriodStart: true, extraImages: true, intervalHours: true },
  });
  if (!store) {
    return { ok: false, error: "Mağaza bulunamadı", status: 404 };
  }
  if (store.category !== ETSY_CUSTOM_CATEGORY) {
    return { ok: false, error: "Fotoğraftan üretim için Kendi Ürünlerim kategorisinde bir mağaza seçmelisin", status: 409 };
  }
  if (store.status !== "active" || store.paymentStatus !== "paid" || !store.automationActive ||
      (store.planExpiresAt && store.planExpiresAt <= new Date())) {
    return { ok: false, error: "Fotoğraftan ürün üretmek için aktif Etsy paketi ve açık otomasyon gerekli", status: 403 };
  }
  const quota = await etsyQuota(store);
  if (quota.remaining === 0) return { ok: false, error: "Etsy paketinin bu dönemdeki ürün hakkı doldu", status: 429 };

  const folder = `lean/${input.etsyProfileId}/${randomBytes(12).toString("hex")}`;
  const originalUrl = await uploadToStorage(`${folder}/original.${extOf(mime)}`, input.photo, mime);
  const now = new Date();
  const previous = await prisma.etsyPhotoProduct.findFirst({
    where: { etsyStoreId: store.id, status: "processing", scheduledAt: { not: null } },
    orderBy: { scheduledAt: "desc" },
    select: { scheduledAt: true },
  });
  const intervalMs = Math.max(1, store.intervalHours) * 60 * 60 * 1000;
  const previousSlot = previous?.scheduledAt?.getTime() ?? 0;
  const scheduledAt = new Date(previousSlot > now.getTime() ? previousSlot + intervalMs : now.getTime());

  const row = await prisma.etsyPhotoProduct.create({
    data: {
      userId: input.userId,
      etsyProfileId: input.etsyProfileId,
      etsyStoreId: store.id,
      note: input.note,
      price: input.price,
      currency: store.currency,
      originalUrl,
      scheduledAt,
      sourceKey: input.sourceKey,
      sceneJobs: initialScenes(
        input.sourceKey ? Math.min(9, etsyImageCount(store.extraImages)) : etsyImageCount(store.extraImages) - 1
      ) as unknown as object,
    },
  });
  return { ok: true, id: row.id, scheduledAt: scheduledAt.toISOString() };
}

// ── 2. AI metin ──────────────────────────────────────────────────────────────

async function generateCopy(originalUrl: string, note: string | null): Promise<EtsyCopy> {
  const apiKey = openAiApiKey();
  if (!apiKey) throw new Error("VITE_OPENAI_API_KEY veya OPENAI_API_KEY tanımlı değil");
  const { bytes, mime } = await downloadImage(originalUrl, PHOTO_MAX_BYTES);
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      ...ETSY_TEXT_MODEL,
      max_completion_tokens: 2000,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: buildEtsyCopyPrompt(note) },
            {
              type: "image_url",
              image_url: { url: `data:${mime};base64,${Buffer.from(bytes).toString("base64")}` },
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`OpenAI metin servisi HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  const payload = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  const text = payload.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("OpenAI metin yanıtı boş");
  return parseEtsyCopy(text);
}

// ── 3. Ortam görselleri ──────────────────────────────────────────────────────

async function submitScene(job: SceneJob, id: string, title: string, sourceUrl: string): Promise<SceneJob> {
  const attempt = job.attempts + 1;
  try {
    const created = await createJob({
      prompt: buildScenePrompt(job.scene, title),
      imageUrl: sourceUrl,
      clientRef: `etsy:${id}:${job.scene}:${attempt}`,
    });
    return { ...job, jobId: created.id, status: created.status, imageUrl: created.image_url, attempts: attempt, error: null };
  } catch (err) {
    const msg = errText(err);
    // Geçici hata (limit/sunucu): hak yanmaz, sonraki turda tekrar
    if (err instanceof SharkApiError && err.isTemporary) return { ...job, error: msg };
    return { ...job, status: "failed", attempts: MAX_SCENE_ATTEMPTS, error: msg };
  }
}

async function pollScene(job: SceneJob): Promise<SceneJob> {
  if (!job.jobId) return job;
  try {
    const j = await getJob(job.jobId);
    return { ...job, status: j.status, imageUrl: j.image_url, error: j.status === "done" ? null : j.error ?? job.error };
  } catch (err) {
    if (err instanceof SharkApiError && err.status === 404) return { ...job, status: "expired", error: "SharkAPI işi bulunamadı" };
    return { ...job, error: errText(err) };
  }
}

async function advanceScenes(id: string, raw: unknown, title: string, sourceUrl: string): Promise<SceneJob[]> {
  const next: SceneJob[] = [];
  for (const job of readScenes(raw)) {
    if (sceneNeedsSubmit(job)) next.push(await submitScene(job, id, title, sourceUrl));
    else if (job.jobId && !isFinalStatus(job.status)) next.push(await pollScene(job));
    else next.push(job);
  }
  return next;
}

// ── 4. EtsyFlow'a yazma ──────────────────────────────────────────────────────

/** SharkAPI çıktıları kalıcı değil → depoya kopyalanır. */
async function persistScenes(folderOf: string, urls: string[]): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < urls.length; i++) {
    const { bytes, mime } = await downloadImage(urls[i], SCENE_DOWNLOAD_MAX_BYTES);
    out.push(await uploadToStorage(`${folderOf}/scene-${i + 1}.${extOf(mime)}`, bytes, mime));
  }
  return out;
}

/** Orijinal fotoğrafın klasörü (aynı klasöre sahne görselleri yazılır). */
interface ReadyRow {
  id: string;
  userId: string;
  etsyProfileId: string;
  etsyStoreId: string;
  price: number;
  currency: string;
  originalUrl: string;
  sourceKey: string | null;
  title: string;
  description: string;
  tags: string[];
}

async function insertEtsyProduct(row: ReadyRow, images: string[]): Promise<string> {
  const [source, supplierId] = row.sourceKey?.split(":") ?? [];
  const supplierUrl = source === "1688" ? `https://detail.1688.com/offer/${supplierId}.html`
    : source === "aliexpress" ? `https://www.aliexpress.com/item/${supplierId}.html` : null;
  const product = await prisma.etsyProduct.create({
    data: {
      userId: row.userId,
      storeId: row.etsyStoreId,
      title: row.title,
      description: row.description,
      tags: row.tags,
      price: row.price,
      currency: row.currency,
      images,
      sourceUrl: supplierUrl ?? row.originalUrl,
      status: "pending",
      uploadStatus: "waiting",
    },
  });
  return product.id;
}

// ── Worker adımı ─────────────────────────────────────────────────────────────

export type AdvanceResult = "queued" | "pending" | "failed" | "skip";

async function fail(id: string, reason: string): Promise<AdvanceResult> {
  await prisma.etsyPhotoProduct.update({ where: { id }, data: { status: "failed", error: reason.slice(0, 500) } });
  return "failed";
}

export async function advancePhotoProduct(id: string): Promise<AdvanceResult> {
  const row = await prisma.etsyPhotoProduct.findUnique({ where: { id } });
  if (!row || row.status !== "processing") return "skip";
  if (!isPhotoProductConfigured()) return fail(id, "AI anahtarları (VITE_OPENAI_API_KEY / SHARKAPI_KEY) tanımlı değil");

  // a) Metin — görsel istemi başlığı kullandığı için önce
  let { title, description, tags } = row;
  if (!title || !description || tags.length === 0) {
    try {
      const copy = await generateCopy(row.originalUrl, row.note);
      ({ title, description, tags } = copy);
      await prisma.etsyPhotoProduct.update({ where: { id }, data: { ...copy, error: null } });
    } catch (err) {
      const attempts = row.copyAttempts + 1;
      if (attempts >= MAX_COPY_ATTEMPTS) return fail(id, `AI başlık/açıklama yazılamadı: ${errText(err)}`);
      await prisma.etsyPhotoProduct.update({ where: { id }, data: { copyAttempts: attempts, error: errText(err) } });
      return "pending";
    }
  }

  // b) Ortam görselleri
  const jobs = await advanceScenes(id, row.sceneJobs, title, row.originalUrl);
  const result = summarizeScenes(jobs, row.startedAt, new Date());
  await prisma.etsyPhotoProduct.update({ where: { id }, data: { sceneJobs: jobs as unknown as object } });
  if (result.state === "failed") return fail(id, `Ortam görselleri üretilemedi: ${result.reason}`);
  if (result.state === "pending") return "pending";

  // c) Depoya kopyala + EtsyFlow'a yaz (bir kez)
  if (row.etsyProductId) return "queued";
  try {
    const scenes = await persistScenes(`lean/${row.etsyProfileId}/${row.id}`, result.urls);
    // Satıcının fotoğrafı bizim değil, tedarikçi ürününde yayınlanmaz.
    const images = row.sourceKey ? scenes : [row.originalUrl, ...scenes];
    const etsyProductId = await insertEtsyProduct({ ...row, title, description, tags }, images);
    await prisma.etsyPhotoProduct.update({
      where: { id },
      data: { status: "queued", sceneUrls: scenes, etsyProductId, error: null },
    });
    return "queued";
  } catch (err) {
    return fail(id, errText(err));
  }
}

/**
 * Başarısız ürünü yeniden dener: metin korunur; görseller hepsi bittiyse korunur
 * (yalnız kayıt adımı tekrarlanır, ücret yok), yoksa baştan üretilir.
 */
export async function resetPhotoProduct(id: string, userId: string): Promise<boolean> {
  const row = await prisma.etsyPhotoProduct.findFirst({ where: { id, userId, status: "failed" } });
  if (!row) return false;
  const store = await prisma.etsyStore.findFirst({ where: { id: row.etsyStoreId, userId } });
  if (!store || store.paymentStatus !== "paid" || store.status !== "active" || !store.automationActive ||
      (store.planExpiresAt && store.planExpiresAt <= new Date()) || (await etsyQuota(store)).remaining === 0) return false;
  const scenesDone = readScenes(row.sceneJobs).every((j) => j.status === "done" && j.imageUrl);
  const res = await prisma.etsyPhotoProduct.updateMany({
    where: { id, userId, status: "failed" },
    data: {
      status: "processing",
      error: null,
      copyAttempts: 0,
      ...(scenesDone ? {} : { sceneJobs: initialScenes(readScenes(row.sceneJobs).length) as unknown as object }),
      startedAt: new Date(),
    },
  });
  return res.count === 1;
}
