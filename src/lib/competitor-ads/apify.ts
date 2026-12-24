// ABD Meta reklamları — Apify actor'ü (curious_coder/facebook-ads-library-scraper)
// REST ile, BEKLEMEDEN: run başlatılır, durum UI yokladıkça kontrol edilir
// (serverless-safe; reklam videosuyla aynı desen).
//
// Neden Apify: Meta'nın resmi Ad Library API'si ticari reklamı yalnız AB/UK için
// verir; ABD reklamları için Ad Library web sonuçlarını toplayan actor gerekir.
// Alan eşlemesi Radar'da canlı doğrulandı (urun-radari/.../apify-ads.ts, 2026-10-31).
//
// MALİYET KORUMASI: run başına USD tavanı + kayıt sınırı + süre sınırı (Apify run'ı
// kendisi durdurur).

const API = "https://api.apify.com/v2";
const ACTOR_ID = process.env.COMPETITOR_ADS_ACTOR_ID || "curious_coder~facebook-ads-library-scraper";

export const MAX_ADS_PER_SCAN = 30;
const RUN_TIMEOUT_SECS = 180;
const MAX_CHARGE_USD = 0.2;
const HTTP_TIMEOUT_MS = 20_000;

export function isApifyConfigured(): boolean {
  return Boolean(process.env.APIFY_TOKEN);
}

function authHeaders(): Record<string, string> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN eksik.");
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

/** Ad Library arama URL'i: ABD, yalnız yayındaki reklamlar, anahtar kelime. */
export function buildUsAdLibraryUrl(keyword: string): string {
  const q = new URLSearchParams({
    active_status: "active",
    ad_type: "all",
    country: "US",
    q: keyword,
    search_type: "keyword_unordered",
    media_type: "all",
  });
  return `https://www.facebook.com/ads/library/?${q.toString()}`;
}

export async function apifyFetch(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: authHeaders(),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Apify ${res.status}`);
  return res.json();
}

/** Run'ı başlatır (beklemez) → run id. */
export async function startAdLibraryRun(keyword: string): Promise<string> {
  const params = new URLSearchParams({
    timeout: String(RUN_TIMEOUT_SECS),
    maxItems: String(MAX_ADS_PER_SCAN),
    maxTotalChargeUsd: String(MAX_CHARGE_USD),
  });
  const body = {
    urls: [{ url: buildUsAdLibraryUrl(keyword) }],
    count: MAX_ADS_PER_SCAN,
    limitPerSource: MAX_ADS_PER_SCAN,
    scrapeAdDetails: false,
  };
  const json = (await apifyFetch(`/acts/${ACTOR_ID}/runs?${params.toString()}`, {
    method: "POST",
    body: JSON.stringify(body),
  })) as { data?: { id?: string } };
  const id = json.data?.id;
  if (!id) throw new Error("Apify run id dönmedi");
  return id;
}

export type RunState =
  | { kind: "running" }
  | { kind: "finished"; datasetId: string }
  | { kind: "failed" };

/** Saf: Apify run durumunu bizim üç duruma çevirir. Süre/USD tavanıyla durmuş run'ın kısmi sonucu da kullanılır. */
export function classifyRunStatus(status: string | undefined, datasetId: string | undefined): RunState {
  if (status === "READY" || status === "RUNNING" || status === "TIMING-OUT" || status === "ABORTING") {
    return { kind: "running" };
  }
  if ((status === "SUCCEEDED" || status === "TIMED-OUT" || status === "ABORTED") && datasetId) {
    return { kind: "finished", datasetId };
  }
  return { kind: "failed" };
}

export async function getRunState(runId: string): Promise<RunState> {
  const json = (await apifyFetch(`/actor-runs/${encodeURIComponent(runId)}`)) as {
    data?: { status?: string; defaultDatasetId?: string };
  };
  return classifyRunStatus(json.data?.status, json.data?.defaultDatasetId);
}

export async function getDatasetItems(datasetId: string): Promise<Record<string, unknown>[]> {
  const json = await apifyFetch(
    `/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&limit=${MAX_ADS_PER_SCAN}`
  );
  return Array.isArray(json) ? (json as Record<string, unknown>[]) : [];
}

/** Süre aşımında run'ı durdurur (ücret işlemesin). Hata yutulur — en kötü Apify kendi süresinde durur. */
export async function abortRun(runId: string): Promise<void> {
  await apifyFetch(`/actor-runs/${encodeURIComponent(runId)}/abort`, { method: "POST" }).catch(() => {});
}
