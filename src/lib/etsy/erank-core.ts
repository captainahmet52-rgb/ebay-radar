// eRank kelime araştırması — saf kurallar (test edilir, DB/ağ yok): ayrıştırma, "iyi kelime", hız ve günlük hak.

export const KEYWORD_MAX = 80;
export const MAX_ROWS = 300;
const INT_MAX = 2_000_000_000;

/** "İyi" kelime eşikleri. */
export const GOOD_MIN_SEARCHES = 100;
export const GOOD_MAX_COMPETITION = 50_000;
export const GOOD_MAX_DIFFICULTY = 60;

/** İki arama arası en az bekleme + küçük dağılım. */
export const MIN_GAP_MS = 3 * 60_000;
export const GAP_SPREAD_MS = 90_000;
export const LEASE_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 3;
export const REFRESH_DAYS = 30;
/** Üyeliğin hakkı henüz okunamadıysa günlük temkinli üst sınır. */
export const FALLBACK_DAILY_CAP = 50;

export function cleanKeyword(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const k = raw.toLowerCase().replace(/[^\p{L}\p{N} '&-]/gu, " ").replace(/\s+/g, " ").trim();
  return k.length >= 2 && k.length <= KEYWORD_MAX ? k : null;
}

export interface KeywordRow {
  keyword: string;
  avgSearches: number | null;
  avgClicks: number | null;
  ctr: number | null;
  competition: number | null;
  difficulty: number | null;
}

export function isGoodKeyword(r: Pick<KeywordRow, "avgSearches" | "competition" | "difficulty">): boolean {
  if (r.avgSearches === null || r.competition === null || r.difficulty === null) return false;
  return r.avgSearches >= GOOD_MIN_SEARCHES && r.competition <= GOOD_MAX_COMPETITION && r.difficulty <= GOOD_MAX_DIFFICULTY;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): unknown[] => {
  const a = Array.isArray(v) ? v : obj(v).data;
  return Array.isArray(a) ? a.slice(0, MAX_ROWS) : [];
};

/** Sayı, sayı metni ya da {order_value}; yoksa null (asla 0 uydurulmaz). */
function num(v: unknown): number | null {
  const x = v && typeof v === "object" ? obj(v).order_value : v;
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= INT_MAX ? n : null;
}
const int = (v: unknown) => {
  const n = num(v);
  return n === null ? null : Math.round(n);
};

export interface ErankPayload {
  stats?: unknown;
  near?: unknown;
  related?: unknown;
  competition?: unknown;
  difficulty?: unknown;
}

export function parseErankPayload(query: string, payload: ErankPayload): KeywordRow[] {
  const competition = obj(payload.competition);
  const difficulty = obj(payload.difficulty);
  const stats = obj(obj(payload.stats).data ?? payload.stats);
  const out = new Map<string, KeywordRow>();
  const raws = [...list(payload.related), ...list(payload.near), ...("avg_searches" in stats ? [{ ...stats, keyword: query }] : [])];
  for (const item of raws) {
    const r = obj(item);
    const keyword = cleanKeyword(r.keyword);
    if (!keyword || out.has(keyword) || out.size >= MAX_ROWS) continue;
    const key = String(r.keyword).toLowerCase();
    const row: KeywordRow = {
      keyword,
      avgSearches: int(r.avg_searches),
      avgClicks: int(r.avg_clicks),
      ctr: num(r.ctr),
      competition: int(competition[key]) ?? int(r.competition),
      difficulty: int(difficulty[key]) ?? int(r.difficulty),
    };
    // Hiç rakamı olmayan satır depoya girmez
    if (row.avgSearches !== null || row.competition !== null || row.difficulty !== null) out.set(keyword, row);
  }
  return [...out.values()];
}

export interface QuotaState {
  countDay: string | null;
  todayCount: number;
  quotaUsed: number | null;
  quotaLimit: number | null;
}

export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

/** Günlük hak bitti mi? Sayaçlar yalnız bugünün (UTC) kaydıysa geçerlidir. */
export function quotaExhausted(a: QuotaState, now: Date): boolean {
  if (a.countDay !== utcDay(now)) return false;
  const limit = a.quotaLimit ?? FALLBACK_DAILY_CAP;
  return (a.quotaUsed ?? 0) >= limit || a.todayCount >= limit;
}

export const secondsToNextUtcDay = (now: Date) => Math.ceil((86_400_000 - (now.getTime() % 86_400_000)) / 1000);

/** Son aramanın başlangıcına göre kalan bekleme (ms). Dağılım başlangıç anından türetilir: her soruşta aynı. */
export function paceWaitMs(lastStartedAt: Date | null, now: Date): number {
  if (!lastStartedAt) return 0;
  const t = lastStartedAt.getTime();
  return Math.max(0, t + MIN_GAP_MS + (t % GAP_SPREAD_MS) - now.getTime());
}
