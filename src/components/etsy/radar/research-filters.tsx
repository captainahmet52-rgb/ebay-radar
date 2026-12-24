"use client";

import type { ResearchFilters, ResearchSort } from "@/lib/etsy/research-filter";
import { button } from "./match-send";

const field = "min-h-10 rounded-xl border border-white/10 bg-slate-900 px-3 text-xs text-stone-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400";
const pressed = "border-orange-400/50 bg-orange-400/10 text-orange-200";
const SOLD = [0, 100, 500, 1000, 5000];
const RATINGS = [0, 4, 4.5, 4.8];
const COUNTS = [0, 10, 50, 100, 500];
const SORTS: [ResearchSort, string][] = [["order", "Arama sırası"], ["sold", "Çok satan"], ["cheap", "En ucuz"], ["expensive", "En pahalı"]];

export function ResearchFilterBar({ filters, reviews, onChange }: { filters: ResearchFilters; reviews: boolean; onChange: (next: ResearchFilters) => void }) {
  const set = (patch: Partial<ResearchFilters>) => onChange({ ...filters, ...patch });
  const toggle = (key: "unsentOnly" | "safeOnly" | "reviewed" | "photoReviewed", label: string) => (
    <button type="button" aria-pressed={filters[key]} onClick={() => set({ [key]: !filters[key] })} className={`${button} ${filters[key] ? pressed : ""}`}>
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Süzgeç" className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold text-stone-400">Süz</span>
      {toggle("unsentOnly", "Mağazama atılmamış")}
      <select aria-label="Satış" value={filters.minSold} onChange={(event) => set({ minSold: Number(event.target.value) })} className={field}>
        {SOLD.map((value) => <option key={value} value={value}>{value ? `Satış: ${value.toLocaleString("tr-TR")}+` : "Satış: hepsi"}</option>)}
      </select>
      <input type="number" min={0} aria-label="En az fiyat (dolar)" placeholder="$ en az" value={filters.minUsd} onChange={(event) => set({ minUsd: event.target.value })} className={`w-24 ${field}`} />
      <input type="number" min={0} aria-label="En çok fiyat (dolar)" placeholder="$ en çok" value={filters.maxUsd} onChange={(event) => set({ maxUsd: event.target.value })} className={`w-24 ${field}`} />
      {toggle("safeOnly", "Riskli olmayanlar")}
      {reviews && <>
        {toggle("reviewed", "Yorumlu")}
        {toggle("photoReviewed", "Resimli yorumlu")}
        <select aria-label="Puan" value={filters.minRating} onChange={(event) => set({ minRating: Number(event.target.value) })} className={field}>
          {RATINGS.map((value) => <option key={value} value={value}>{value ? `Puan: ${value}+` : "Puan: hepsi"}</option>)}
        </select>
        <select aria-label="Yorum sayısı" value={filters.minReviews} onChange={(event) => set({ minReviews: Number(event.target.value) })} className={field}>
          {COUNTS.map((value) => <option key={value} value={value}>{value ? `Yorum: ${value}+` : "Yorum: hepsi"}</option>)}
        </select>
      </>}
      <label className="flex items-center gap-2 text-xs font-semibold text-stone-400">
        Sırala
        <select value={filters.sort} onChange={(event) => set({ sort: event.target.value as ResearchSort })} className={field}>
          {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
  );
}
