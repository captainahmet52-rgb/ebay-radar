// Etsy "fotoğraftan ürün" — kullanıcının kendi ürünü tek fotoğraftan Etsy ilanına.
//
//  1. createPhotoProduct: fotoğraf EtsyFlow deposuna (product-images, herkese açık)
//     yüklenir, kayıt açılır, worker işi kuyruğa girer.
//  2. advancePhotoProduct (worker, ~1 dk arayla): önce AI metin (Claude, fotoğrafa
//     bakarak başlık + açıklama + 13 etiket), sonra 3 ortam görseli (SharkAPI).
//  3. Hepsi hazır olunca görseller depoya kopyalanır (SharkAPI adresi kalıcı değil),
//     ürün EtsyFlow products tablosuna upload_status=waiting yazılır → Etsy eklentisi
//     4 fotoğrafla (orijinal + 3 ortam) yükler. Fiyat kullanıcının girdiği fiyattır.
//
// Yedek yok: AI metin ya da görsel üretilemezse ürün sıraya GİRMEZ, "failed" olur ve
// kullanıcı panelden tekrar dener.

import Anthropic from "@anthropic-ai/sdk";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { etsyflowAdmin } from "@/lib/etsyflow";
import { createJob, getJob, isFinalStatus, isSharkApiConfigured, SharkApiError } from "@/lib/sharkapi";
import {
  MAX_COPY_ATTEMPTS,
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

const BUCKET = "product-images";
const MODEL = "claude-haiku-4-5";
const SCENE_DOWNLOAD_MAX_BYTES = 15 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 60_000;

export function isPhotoProductConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY) && isSharkApiConfigured();
}

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 300);
}

/** EtsyFlow deposuna yükler, herkese açık adresi döner. */
async function uploadToStorage(path: string, bytes: Uint8Array, mime: ImageMime): Promise<string> {
  const storage = etsyflowAdmin().storage.from(BUCKET);
  const { error } = await storage.upload(path, bytes, { contentType: mime, upsert: true });
  if (error) throw new Error(`Görsel depoya yüklenemedi: ${error.message}`);
  return storage.getPublicUrl(path).data.publicUrl;
}

/** Görseli indirir; boyut ve gerçek tür kontrol edilir. */
async function downloadImage(url: string, maxBytes: number): Promise<{ bytes: Uint8Array; mime: ImageMime }> {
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
}

export type CreateResult = { ok: true; id: string } | { ok: false; error: string; status: number };

export async function createPhotoProduct(input: NewPhotoProduct): Promise<CreateResult> {
  if (input.photo.length < PHOTO_MIN_BYTES || input.photo.length > PHOTO_MAX_BYTES) {
    return { ok: false, error: "Fotoğraf 5 KB ile 5 MB arasında olmalı", status: 400 };
  }
  const mime = sniffImageMime(input.photo);
  if (!mime) return { ok: false, error: "Yalnız JPG, PNG veya WEBP fotoğraf yüklenebilir", status: 400 };

  const db = etsyflowAdmin();
  const { data: store, error: storeErr } = await db
    .from("stores")
    .select("id, user_id, currency")
    .eq("id", input.storeId)
    .maybeSingle();
  if (storeErr) throw new Error(storeErr.message);
  if (!store || store.user_id !== input.etsyProfileId) {
    return { ok: false, error: "Mağaza bulunamadı", status: 404 };
  }

  const folder = `lean/${input.etsyProfileId}/${randomBytes(12).toString("hex")}`;
  const originalUrl = await uploadToStorage(`${folder}/original.${extOf(mime)}`, input.photo, mime);

  const row = await prisma.etsyPhotoProduct.create({
    data: {
      userId: input.userId,
      etsyProfileId: input.etsyProfileId,
      etsyStoreId: store.id,
      note: input.note,
      price: input.price,
      currency: typeof store.currency === "string" && store.currency ? store.currency : "USD",
      originalUrl,
      sceneJobs: initialScenes() as unknown as object,
    },
  });
  return { ok: true, id: row.id };
}

// ── 2. AI metin ──────────────────────────────────────────────────────────────

async function generateCopy(originalUrl: string, note: string | null): Promise<EtsyCopy> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY tanımlı değil");
  const { bytes, mime } = await downloadImage(originalUrl, PHOTO_MAX_BYTES);
  const client = new Anthropic({ apiKey, timeout: 90_000, maxRetries: 1 });
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 2000,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mime, data: Buffer.from(bytes).toString("base64") } },
          { type: "text", text: buildEtsyCopyPrompt(note) },
        ],
      },
    ],
  });
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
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
function folderFromOriginal(originalUrl: string): string {
  const marker = `/${BUCKET}/`;
  const path = decodeURIComponent(new URL(originalUrl).pathname);
  const at = path.indexOf(marker);
  if (at === -1) throw new Error("Orijinal fotoğraf adresi tanınmadı");
  return path.slice(at + marker.length).replace(/\/[^/]+$/, "");
}

interface ReadyRow {
  id: string;
  etsyProfileId: string;
  etsyStoreId: string;
  price: number;
  currency: string;
  originalUrl: string;
  title: string;
  description: string;
  tags: string[];
}

async function insertEtsyProduct(row: ReadyRow, images: string[]): Promise<string> {
  const { data, error } = await etsyflowAdmin()
    .from("products")
    .insert({
      user_id: row.etsyProfileId,
      store_id: row.etsyStoreId,
      title: row.title,
      description: row.description,
      tags: row.tags,
      price: row.price,
      suggested_price: row.price,
      currency: row.currency,
      images,
      image_urls: images,
      reference_image: row.originalUrl,
      source: "own_photo",
      status: "pending",
      upload_status: "waiting",
    })
    .select("id")
    .single();
  if (error) throw new Error(`Etsy ürünü kaydedilemedi: ${error.message}`);
  return String(data.id);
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
  if (!isPhotoProductConfigured()) return fail(id, "AI anahtarları (ANTHROPIC_API_KEY / SHARKAPI_KEY) tanımlı değil");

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
    const scenes = await persistScenes(folderFromOriginal(row.originalUrl), result.urls);
    const images = [row.originalUrl, ...scenes];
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
  const scenesDone = readScenes(row.sceneJobs).every((j) => j.status === "done" && j.imageUrl);
  const res = await prisma.etsyPhotoProduct.updateMany({
    where: { id, userId, status: "failed" },
    data: {
      status: "processing",
      error: null,
      copyAttempts: 0,
      ...(scenesDone ? {} : { sceneJobs: initialScenes() as unknown as object }),
      startedAt: new Date(),
    },
  });
  return res.count === 1;
}
