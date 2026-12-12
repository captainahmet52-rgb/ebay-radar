// Kaptan Paneli ortak sınıflar (koyu / mor-parlak dil — mevcut Kaptan görünümü).
export const CARD = "rounded-xl border border-slate-800 bg-slate-900/60 p-4";
export const GRADIENT_BTN =
  "inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50 transition";
export const INPUT = "w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-500 outline-none";

/** Sekmeler arası rozet yenileme: sipariş / görev değişince çağır. */
export const KAPTAN_REFRESH_EVENT = "kaptan:refresh";
export function notifyKaptanRefresh(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(KAPTAN_REFRESH_EVENT));
}
