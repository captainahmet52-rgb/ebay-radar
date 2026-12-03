// Reklam videosu fal işleri: sahne başına Kling image-to-video + ffmpeg compose
// (sahneleri art arda dizip seslendirmeyi altına koyar). Hepsi fal KUYRUĞUNA
// gönderilir, beklenmez — durum UI yokladıkça kontrol edilir (UGC ile aynı desen).
import { fal } from "@fal-ai/client";
import { ensureFalConfig, isPermanentFalError } from "@/lib/ugc-video/fal";
import { AD_SCENE_SECONDS } from "./storyboard";

// Model env ile değiştirilebilir (fiyat/kalite); varsayılan: Kling 2.1 standart
const SCENE_MODEL = process.env.AD_VIDEO_SCENE_MODEL || "fal-ai/kling-video/v2.1/standard/image-to-video";
const COMPOSE_MODEL = "fal-ai/ffmpeg-api/compose";

const NEGATIVE = "blur, distortion, deformed product, extra objects, text, watermark, low quality";

export type FalJobState =
  | { status: "pending" }
  | { status: "done"; url: string }
  | { status: "failed" };

export async function submitSceneJob(imageUrl: string, prompt: string): Promise<string> {
  ensureFalConfig();
  const { request_id } = await fal.queue.submit(SCENE_MODEL, {
    input: { image_url: imageUrl, prompt, duration: String(AD_SCENE_SECONDS), negative_prompt: NEGATIVE },
  });
  return request_id;
}

/** Sahne klipleri + ses → tek video. Zamanlar milisaniye. */
export function buildComposeTracks(sceneUrls: string[], audioUrl: string | null) {
  const ms = AD_SCENE_SECONDS * 1000;
  const tracks: { id: string; type: "video" | "audio"; keyframes: { url: string; timestamp: number; duration: number }[] }[] = [
    {
      id: "scenes",
      type: "video",
      keyframes: sceneUrls.map((url, i) => ({ url, timestamp: i * ms, duration: ms })),
    },
  ];
  if (audioUrl) {
    tracks.push({ id: "voice", type: "audio", keyframes: [{ url: audioUrl, timestamp: 0, duration: sceneUrls.length * ms }] });
  }
  return tracks;
}

export async function submitComposeJob(sceneUrls: string[], audioUrl: string | null): Promise<string> {
  ensureFalConfig();
  const { request_id } = await fal.queue.submit(COMPOSE_MODEL, {
    input: { tracks: buildComposeTracks(sceneUrls, audioUrl) },
  });
  return request_id;
}

async function checkJob(model: string, requestId: string, pickUrl: (data: unknown) => string | undefined): Promise<FalJobState> {
  ensureFalConfig();
  const status = await fal.queue.status(model, { requestId });
  if (status.status !== "COMPLETED") return { status: "pending" };
  // fal'da başarısız iş de COMPLETED olur; sonuç istenince kalıcı 4xx fırlatır.
  // Geçici hatalar (429/5xx/ağ) yukarı fırlar → sonraki yoklamada tekrar denenir.
  try {
    const result = await fal.queue.result(model, { requestId });
    const url = pickUrl(result.data);
    return url ? { status: "done", url } : { status: "failed" };
  } catch (err) {
    if (isPermanentFalError(err)) return { status: "failed" };
    throw err;
  }
}

export function checkSceneJob(requestId: string): Promise<FalJobState> {
  return checkJob(SCENE_MODEL, requestId, (d) => (d as { video?: { url?: string } })?.video?.url);
}

export function checkComposeJob(requestId: string): Promise<FalJobState> {
  return checkJob(COMPOSE_MODEL, requestId, (d) => (d as { video_url?: string })?.video_url);
}
