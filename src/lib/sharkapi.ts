// SharkAPI — asenkron görsel üretimi (listflow.pro/api/sharkapi/v1).
//
// Akış: POST /jobs → 202 {id, status:"queued"} → GET /jobs/{id} (≈10 sn arayla)
// queued → processing → done {image_url} | failed | expired (son durumlar).
// Bir iş genelde 1–3 dk, kuyruk yoğunsa 10+ dk sürer; bu modül BEKLEMEZ —
// yalnız iş açar / durum okur. Bekleme döngüsü çağıranda (BullMQ gecikmeli iş).
//
// GÜVENLİK: anahtar yalnız sunucuda (SHARKAPI_KEY env), ASLA loglanmaz.
// Ağ zaman aşımında iş yine de açılmış olabilir → yeniden göndermeden önce
// client_ref ile son işler listesinde aranır (çift ücret yok).

const BASE_URL = process.env.SHARKAPI_BASE_URL ?? "https://listflow.pro/api/sharkapi/v1";
const REQUEST_TIMEOUT_MS = 60_000;
export const PROMPT_MAX = 4000;
export const CLIENT_REF_MAX = 200;

export type SharkJobStatus = "queued" | "processing" | "done" | "failed" | "expired";

export interface SharkJob {
  id: string;
  status: SharkJobStatus;
  image_url: string | null;
  error: string | null;
  client_ref: string | null;
  queue_position?: number | null;
}

export class SharkApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly retryAfterSec: number | null
  ) {
    super(message);
    this.name = "SharkApiError";
  }

  /** Geçici mi? (429 limit, 5xx, 503 kapalı) — sonra tekrar denenir. */
  get isTemporary(): boolean {
    return this.status === 429 || this.status >= 500 || this.status === 0;
  }
}

export function isSharkApiConfigured(): boolean {
  return Boolean(process.env.SHARKAPI_KEY);
}

export function isFinalStatus(status: string): boolean {
  return status === "done" || status === "failed" || status === "expired";
}

function headers(): Record<string, string> {
  const key = process.env.SHARKAPI_KEY;
  if (!key) throw new SharkApiError("SHARKAPI_KEY tanımlı değil", 0, "not_configured", null);
  return { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: headers(),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof SharkApiError) throw err;
    throw new SharkApiError(
      `SharkAPI ağ hatası: ${err instanceof Error ? err.message : String(err)}`,
      0,
      "network",
      null
    );
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string } } | null)?.error;
    const retry = Number(res.headers.get("retry-after"));
    throw new SharkApiError(
      `SharkAPI ${res.status} ${e?.code ?? ""}: ${(e?.message ?? text).slice(0, 200)}`,
      res.status,
      e?.code ?? null,
      Number.isFinite(retry) && retry > 0 ? retry : null
    );
  }
  return json as T;
}

export interface CreateJobInput {
  prompt: string;
  imageUrl?: string | null;
  clientRef?: string | null;
}

/** Görsel işi açar. Ağ hatasında client_ref ile açılmış iş aranır (çift ücret yok). */
export async function createJob(input: CreateJobInput): Promise<SharkJob> {
  const prompt = input.prompt.slice(0, PROMPT_MAX);
  const clientRef = input.clientRef?.slice(0, CLIENT_REF_MAX) ?? null;
  const body: Record<string, string> = { prompt };
  if (input.imageUrl) body.image_url = input.imageUrl;
  if (clientRef) body.client_ref = clientRef;
  try {
    return await request<SharkJob>("POST", "/jobs", body);
  } catch (err) {
    if (clientRef && err instanceof SharkApiError && err.code === "network") {
      const existing = await findJobByClientRef(clientRef).catch(() => null);
      if (existing) return existing;
    }
    throw err;
  }
}

export async function getJob(id: string): Promise<SharkJob> {
  return request<SharkJob>("GET", `/jobs/${encodeURIComponent(id)}`);
}

/** Son işler içinde client_ref ile arar (çökme/zaman aşımı sonrası kurtarma). */
export async function findJobByClientRef(clientRef: string): Promise<SharkJob | null> {
  const res = await request<{ data?: SharkJob[] }>("GET", "/jobs?limit=100");
  return (res.data ?? []).find((j) => j.client_ref === clientRef) ?? null;
}
