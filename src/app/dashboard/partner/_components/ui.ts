// Partner Paneli ortak sınıflar (koyu / mor-parlak dil — Kaptan paneliyle aynı aile).
export const CARD = "rounded-xl border border-slate-800 bg-slate-900/60 p-4";
export const GRADIENT_BTN =
  "inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 hover:brightness-110 disabled:opacity-50 transition";
export const GHOST_BTN =
  "inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-slate-700 hover:border-slate-500 disabled:opacity-50 transition";
export const INPUT = "w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-fuchsia-500 outline-none";

export function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}
