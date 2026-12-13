// Partner sayfaları — istemci yardımcıları (fetch + Türkçe tarih biçimleri).

export async function requestJson<T = Record<string, unknown>>(url: string, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE" = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : "İşlem yapılamadı");
  return json as T;
}

export function errText(e: unknown, fallback = "İşlem yapılamadı"): string {
  return e instanceof Error ? e.message : fallback;
}

const TZ = "Europe/Istanbul";

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString("tr-TR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
}

export const CHIP = "text-[11px] font-semibold px-2 py-0.5 rounded-full border border-slate-700 bg-slate-800/70 text-slate-300";
export const PANEL_TITLE = "text-sm font-black uppercase tracking-wide text-slate-300";
