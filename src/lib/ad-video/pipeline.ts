// Çok sahneli reklam videosu hattı.
//
// FAZ 1 (üretim isteğinde, ~20-40 sn): kredi ATOMİK düşer → Haiku 4 sahnelik senaryo
//   + seslendirme metni → ElevenLabs ses → 4 sahne fal kuyruğuna (image-to-video).
// FAZ 2 (UI durum yokladıkça): sahneler bitti mi? → hepsi bittiyse birleştirme
//   (ffmpeg compose) kuyruğa → bitti → videoUrl. Herhangi bir adım kalıcı patlarsa
//   ya da 45 dk'da bitmezse kredi BİR KEZ iade edilir.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { creditBalance, debitBalance, writeLedger } from "@/lib/credit-wallet";
import { textToSpeech } from "@/lib/ugc-video/elevenlabs";
import { uploadAudio } from "@/lib/ugc-video/fal";
import { writeAdStoryboard } from "./storyboard";
import { checkComposeJob, checkSceneJob, submitComposeJob, submitSceneJob, type FalJobState } from "./fal-scenes";

// Kaynak maliyet (kabaca): 4 × Kling 2.1 std 5 sn (~$0.25) + ElevenLabs + compose
// + Haiku ≈ $1.1-1.4 → UGC videoyla aynı ~3x marj.
export const AD_VIDEO_PRICE_USD = 4;
const MAX_PROCESSING_MS = 45 * 60 * 1000;
const START_STALL_MS = 5 * 60 * 1000;
// Birleştirme işi gönderilirken başka yoklamanın ikinci kez göndermesini önler
const COMPOSE_CLAIMED = "claimed";

export function isAdVideoConfigured(): boolean {
  return Boolean(process.env.FAL_KEY && process.env.ELEVENLABS_API_KEY);
}

const SceneSchema = z.object({
  role: z.string(),
  prompt: z.string(),
  requestId: z.string().optional(),
  videoUrl: z.string().optional(),
});
export type AdScene = z.infer<typeof SceneSchema>;

export function parseScenes(value: unknown): AdScene[] {
  const parsed = z.array(SceneSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

type SceneProgress = { kind: "failed" } | { kind: "pending" } | { kind: "ready"; urls: string[] };

/** Sahne durumlarından sonraki adım (saf): biri patladıysa failed, hepsi bittiyse ready. */
export function sceneProgress(scenes: AdScene[], states: (FalJobState | null)[]): SceneProgress {
  if (scenes.length === 0) return { kind: "failed" };
  const urls: string[] = [];
  for (let i = 0; i < scenes.length; i++) {
    const state = states[i];
    if (scenes[i].videoUrl) { urls.push(scenes[i].videoUrl as string); continue; }
    if (state?.status === "failed") return { kind: "failed" };
    if (state?.status !== "done") return { kind: "pending" };
    urls.push(state.url);
  }
  return { kind: "ready", urls };
}

function toJson(scenes: AdScene[]): Prisma.InputJsonValue {
  return scenes as unknown as Prisma.InputJsonValue;
}

/** Krediyi ATOMİK düşer + iş kaydını açar. Bakiye yetmezse null (hiçbir şey yazılmaz). */
export async function chargeAndCreateAdJob(userId: string, listingId: string): Promise<{ jobId: string } | null> {
  return prisma.$transaction(async (tx) => {
    if (!(await debitBalance(tx, userId, AD_VIDEO_PRICE_USD))) return null;
    const job = await tx.adVideoJob.create({
      data: { userId, listingId, priceUsd: AD_VIDEO_PRICE_USD, step: "Başlatılıyor…" },
      select: { id: true },
    });
    await writeLedger(tx, {
      userId,
      amountUsd: -AD_VIDEO_PRICE_USD,
      type: "ad_video",
      refId: job.id,
      note: "Reklam videosu üretimi (4 sahne)",
    });
    return { jobId: job.id };
  });
}

async function refundOnce(jobId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const gate = await tx.adVideoJob.updateMany({ where: { id: jobId, refunded: false }, data: { refunded: true } });
    if (gate.count === 0) return;
    const job = await tx.adVideoJob.findUnique({ where: { id: jobId }, select: { userId: true, priceUsd: true } });
    if (!job) return;
    await creditBalance(tx, job.userId, job.priceUsd);
    await writeLedger(tx, {
      userId: job.userId,
      amountUsd: job.priceUsd,
      type: "refund",
      refId: jobId,
      note: "Reklam videosu üretimi başarısız — iade",
    });
  });
}

async function patchJob(jobId: string, data: Prisma.AdVideoJobUpdateInput): Promise<void> {
  await prisma.adVideoJob.update({ where: { id: jobId }, data }).catch((err: unknown) => {
    console.warn(`[ad-video] iş güncellenemedi (${jobId}):`, err instanceof Error ? err.message : err);
  });
}

/** Yalnız hâlâ "processing" olan işi düşürür ve iade eder (tamamlanmış işe dokunmaz). */
async function fail(jobId: string, error: string): Promise<void> {
  const res = await prisma.adVideoJob.updateMany({
    where: { id: jobId, status: "processing" },
    data: { status: "failed", error, step: null, completedAt: new Date() },
  });
  if (res.count > 0) await refundOnce(jobId);
}

/** FAZ 1 — senaryo + ses + sahneleri kuyruğa gönderir. Hata → iade. */
export async function startAdVideo(params: { jobId: string; productImageUrl: string; productTitle: string }): Promise<void> {
  const { jobId } = params;
  try {
    await patchJob(jobId, { step: "Senaryo yazılıyor…" });
    const board = await writeAdStoryboard(params.productImageUrl, params.productTitle, (m) =>
      console.warn(`[ad-video] ${jobId}: ${m}`)
    );

    // Ses ÖNCE: patlarsa henüz ücretli video işi gönderilmemiş olur
    await patchJob(jobId, { step: "Seslendirme hazırlanıyor…", voiceText: board.voiceover });
    const audioUrl = await uploadAudio(await textToSpeech(board.voiceover, board.gender));

    const requestIds = await Promise.all(board.scenes.map((s) => submitSceneJob(params.productImageUrl, s.prompt)));
    const scenes: AdScene[] = board.scenes.map((s, i) => ({ role: s.role, prompt: s.prompt, requestId: requestIds[i] }));

    await patchJob(jobId, {
      scenes: toJson(scenes),
      audioUrl,
      step: "Sahneler üretiliyor… (3-6 dk sürebilir)",
    });
  } catch (err) {
    console.warn(`[ad-video] başlatılamadı (${jobId}):`, err instanceof Error ? err.message : err);
    await fail(jobId, "Video başlatılamadı — kredin iade edildi.");
  }
}

export interface AdVideoRow {
  id: string;
  status: string;
  step: string | null;
  scenes: unknown;
  voiceText: string | null;
  audioUrl: string | null;
  composeRequestId: string | null;
  videoUrl: string | null;
  error: string | null;
  createdAt: Date;
}

async function checkScenes(job: AdVideoRow, scenes: AdScene[]): Promise<void> {
  const states = await Promise.all(
    scenes.map((s) => (s.videoUrl || !s.requestId ? Promise.resolve(null) : checkSceneJob(s.requestId)))
  );
  const progress = sceneProgress(scenes, states);
  if (progress.kind === "failed") {
    await fail(job.id, "Sahnelerden biri üretilemedi — kredin iade edildi.");
    return;
  }
  // Biten sahneleri kaydet (sonraki yoklamada tekrar sorulmasın)
  const updated = scenes.map((s, i) => {
    const st = states[i];
    return st?.status === "done" ? { ...s, videoUrl: st.url } : s;
  });
  const doneCount = updated.filter((s) => s.videoUrl).length;
  if (progress.kind === "pending") {
    await patchJob(job.id, { scenes: toJson(updated), step: `Sahneler üretiliyor… (${doneCount}/${scenes.length})` });
    return;
  }

  // Hepsi hazır → birleştirmeyi yalnız BİR yoklama göndersin
  const claim = await prisma.adVideoJob.updateMany({
    where: { id: job.id, status: "processing", composeRequestId: null },
    data: { composeRequestId: COMPOSE_CLAIMED, scenes: toJson(updated), step: "Sahneler birleştiriliyor…" },
  });
  if (claim.count === 0) return;
  try {
    const requestId = await submitComposeJob(progress.urls, job.audioUrl);
    await patchJob(job.id, { composeRequestId: requestId });
  } catch (err) {
    console.warn(`[ad-video] birleştirme gönderilemedi (${job.id}):`, err instanceof Error ? err.message : err);
    await patchJob(job.id, { composeRequestId: null }); // sonraki yoklamada tekrar
  }
}

async function checkCompose(job: AdVideoRow, requestId: string): Promise<void> {
  const state = await checkComposeJob(requestId);
  if (state.status === "done") {
    await prisma.adVideoJob.updateMany({
      where: { id: job.id, status: "processing" },
      data: { status: "completed", videoUrl: state.url, step: "Tamamlandı", completedAt: new Date() },
    });
  } else if (state.status === "failed") {
    await fail(job.id, "Video birleştirilemedi — kredin iade edildi.");
  }
}

/** FAZ 2 — UI yokladıkça çağrılır; işi bir adım ilerletir (çağıran güncel satırı yeniden okur). */
export async function advanceAdVideo(job: AdVideoRow): Promise<void> {
  if (job.status !== "processing") return;
  const scenes = parseScenes(job.scenes);
  try {
    if (job.composeRequestId && job.composeRequestId !== COMPOSE_CLAIMED) {
      await checkCompose(job, job.composeRequestId);
    } else if (!job.composeRequestId && scenes.some((s) => s.requestId)) {
      await checkScenes(job, scenes);
    }
  } catch (err) {
    // Geçici hata — sonraki yoklamada tekrar (zaman aşımı aşağıda yakalar)
    console.warn(`[ad-video] yoklama hatası (${job.id}):`, err instanceof Error ? err.message : err);
  }
  const ageMs = Date.now() - job.createdAt.getTime();
  // FAZ 1 isteği yarıda öldüyse (sahne hiç gönderilmedi) 45 dk bekletme
  const startStalled = !scenes.some((s) => s.requestId) && ageMs > START_STALL_MS;
  if (startStalled || ageMs > MAX_PROCESSING_MS) {
    await fail(job.id, "Video zaman aşımına uğradı — kredin iade edildi.");
  }
}
