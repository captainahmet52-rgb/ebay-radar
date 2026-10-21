// CJ Dropshipping API istemcisi (taşıma katmanı).
//
// Model: sahibin TEK CJ hesabı (env CJ_API_KEY). Shopify siparişleri bu hesaptan,
// müşterinin Lean Automation bakiyesinden düşülerek verilir (sahibin kararı, 2026-10-21).
// Docs: https://developers.cjdropshipping.com/en/api/api2/api/auth.html
//
// - Erişim token'ı API anahtarıyla alınır (180 gün geçerli; CJ 24 saat içinde aynı
//   token'ı döner) ve süreç içinde önbelleklenir.
// - Hız limiti hesap başına SANİYEDE 1 istek → istekler süreç içinde sıraya alınır.
// - Token log'a yazılmaz.
import { isCjSuccess } from "./logic";

const BASE_URL = "https://developers.cjdropshipping.com/api2.0/v1";
const MIN_INTERVAL_MS = 1_100; // QPS=1 + pay
const MAX_RETRIES = 3;
const TIMEOUT_MS = 30_000;

export class CjApiError extends Error {
  constructor(
    message: string,
    public code: number | null,
    public requestId: string | null,
    /** HTTP durumu — 5xx yanıtı "reddedildi" değil BELİRSİZ sayılır */
    public httpStatus: number | null = null
  ) {
    super(message);
    this.name = "CjApiError";
  }
}

export function isCjConfigured(): boolean {
  return Boolean(process.env.CJ_API_KEY);
}

interface CjEnvelope<T> {
  code?: number;
  result?: boolean;
  success?: boolean;
  message?: string | null;
  data?: T;
  requestId?: string;
}

const state = globalThis as unknown as {
  __cjToken?: { value: string; expiresAt: number };
  __cjLastTokenFetch?: number;
  __cjTokenPromise?: Promise<string>;
  __cjNextSlot?: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Saniyede 1 istek: sıradaki boş zaman dilimini ayırır ve onu bekler. */
async function waitForSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, state.__cjNextSlot ?? 0);
  state.__cjNextSlot = slot + MIN_INTERVAL_MS;
  if (slot > now) await sleep(slot - now);
}

/** Hız limiti ya da token sorunu — CJ işi reddetmedi, sonra tekrar denenebilir. */
export function isTransientCjError(err: unknown): boolean {
  if (!(err instanceof CjApiError)) return false;
  const body = { message: err.message } as CjEnvelope<unknown>;
  const status = err.httpStatus ?? 0;
  return isRateLimited(status, body) || isAuthError(status, body);
}

function isRateLimited(status: number, body: CjEnvelope<unknown> | null): boolean {
  return status === 429 || /too many|frequen|qps|rate limit/i.test(body?.message ?? "");
}

function isAuthError(status: number, body: CjEnvelope<unknown> | null): boolean {
  const msg = body?.message ?? "";
  return status === 401 || /unauthori|(invalid|expired)\W*(access\W*)?token|token\W*(is\W*)?(invalid|expired)/i.test(msg);
}

/** Token yenileme en fazla bu sıklıkla — hatalı anahtarda yenileme fırtınası olmasın. */
const TOKEN_REFETCH_COOLDOWN_MS = 5 * 60 * 1000;

async function rawRequest<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  opts: { query?: Record<string, string | string[] | number | undefined>; body?: unknown; token?: string }
): Promise<{ status: number; body: CjEnvelope<T> | null }> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) url.searchParams.append(k, String(item));
  }
  await waitForSlot();
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { "CJ-Access-Token": opts.token } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as CjEnvelope<T> | null;
  return { status: res.status, body };
}

async function fetchAccessToken(): Promise<string> {
  const apiKey = process.env.CJ_API_KEY;
  if (!apiKey) throw new CjApiError("CJ_API_KEY tanımlı değil", null, null);
  const sinceLast = Date.now() - (state.__cjLastTokenFetch ?? 0);
  if (sinceLast < TOKEN_REFETCH_COOLDOWN_MS) {
    throw new CjApiError("CJ token yakın zamanda alındı ama geçersiz — anahtarı kontrol edin", null, null);
  }
  state.__cjLastTokenFetch = Date.now();
  const { body } = await rawRequest<{ accessToken?: string; accessTokenExpiryDate?: string }>(
    "POST",
    "/authentication/getAccessToken",
    { body: { apiKey } }
  );
  const token = body?.data?.accessToken;
  if (!isCjSuccess(body) || !token) {
    throw new CjApiError(`CJ token alınamadı: ${body?.message ?? "bilinmeyen hata"}`, body?.code ?? null, body?.requestId ?? null);
  }
  const expiry = Date.parse(body?.data?.accessTokenExpiryDate ?? "");
  // Süre okunamazsa 1 gün varsay (CJ 24 saat içinde aynı token'ı döndüğü için güvenli)
  const expiresAt = Number.isFinite(expiry) ? expiry - 60 * 60 * 1000 : Date.now() + 24 * 60 * 60 * 1000;
  state.__cjToken = { value: token, expiresAt };
  return token;
}

async function getToken(): Promise<string> {
  if (state.__cjToken && state.__cjToken.expiresAt > Date.now()) return state.__cjToken.value;
  // Aynı anda birden çok istek token isterse tek çağrı yapılır
  state.__cjTokenPromise ??= fetchAccessToken().finally(() => {
    state.__cjTokenPromise = undefined;
  });
  return state.__cjTokenPromise;
}

/**
 * CJ API çağrısı: başarı zarfını açar, `data`yı döner. Hız limitinde bekleyip
 * tekrar dener, token geçersizse bir kez yenileyip tekrar dener.
 *
 * `idempotent: false` (sipariş oluşturma / ödeme): 5xx/zaman aşımında TEKRAR
 * DENENMEZ — istek CJ'ye ulaşıp yanıt kaybolduysa ikinci deneme çift sipariş/çift
 * ödeme yaratır. Hız limiti (istek hiç işlenmedi) ve token hatası yine tekrarlanır.
 */
export async function cjRequest<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  opts: {
    query?: Record<string, string | string[] | number | undefined>;
    body?: unknown;
    idempotent?: boolean;
  } = {}
): Promise<T> {
  const idempotent = opts.idempotent ?? true;
  let refreshedToken = false;
  for (let attempt = 0; ; attempt++) {
    const token = await getToken();
    const { status, body } = await rawRequest<T>(method, path, { ...opts, token });

    if (isCjSuccess(body)) return body?.data as T;

    if (isRateLimited(status, body) && attempt < MAX_RETRIES) {
      await sleep(MIN_INTERVAL_MS * (attempt + 2));
      continue;
    }
    if (isAuthError(status, body) && !refreshedToken) {
      state.__cjToken = undefined;
      refreshedToken = true;
      continue;
    }
    if (idempotent && status >= 500 && attempt < MAX_RETRIES) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    throw new CjApiError(
      `CJ ${method} ${path} hatası: ${body?.message ?? `HTTP ${status}`}`,
      body?.code ?? null,
      body?.requestId ?? null,
      status
    );
  }
}
