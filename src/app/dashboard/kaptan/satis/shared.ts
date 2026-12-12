// Satış Havuzu — istemci ortak tipler ve küçük yardımcılar.
import type { AdminClaimedLead, MyLead, PoolView } from "@/lib/kaptan/sales";

export type { AdminClaimedLead, MyLead, PoolView };
export interface TodayTiles {
  calls: number;
  sales: number;
  appointments: number;
}
export interface SalesPayload {
  role: "admin" | "operator";
  today: TodayTiles;
  mine: MyLead[];
  pool: PoolView;
  adminClaimed: AdminClaimedLead[] | null;
}

export async function postJson(url: string, body: Record<string, unknown>): Promise<void> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "İşlem yapılamadı");
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const CHIP = "text-[11px] font-semibold px-2 py-0.5 rounded-full border border-slate-700 bg-slate-800/70 text-slate-300";
export const CARD = "rounded-xl border border-slate-800 bg-slate-900/60";
export const INPUT = "rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-violet-500 outline-none";
export const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3.5 py-2 text-sm font-bold text-white shadow-lg shadow-violet-500/20 hover:brightness-110 disabled:opacity-50";
export const BTN_GHOST =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50";
