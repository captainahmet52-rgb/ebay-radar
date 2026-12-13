"use client";

// "Depoda ne var" özeti — hazır ürün sayısı, fiyat dağılımı, talep kanıtı ve "nasıl seçiliyor" listesi.
// Veri /api/depot/stats'tan gelir (aggregate, ~10 dk önbellekli).

import useSWR from "swr";
import { motion } from "framer-motion";
import { BadgeCheck, Boxes, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { fetcher } from "@/lib/fetcher";

interface Summary {
  market: string;
  readyCount: number;
  avgPrice: number | null;
  minPrice: number | null;
  todayCount: number;
  priceBands: { label: string; count: number }[];
  demand: { sold100: number; sold500: number; sold1000: number };
  computedAt: string;
}

const SELECTION_RULES: { text: string; muted?: boolean }[] = [
  { text: "Amazon'da stokta olan ürünler (stoksuz görünenler listeye girmez)" },
  { text: "Satış kanıtı: rakiplerde satılmış adede göre sıralanır; kâr × talep skoru en yüksek olan önce yüklenir" },
  { text: "Marka riski (VeRO / yasaklı marka) yayından önce kontrol edilir; riskli ürün eBay'e hiç gönderilmez" },
  { text: "Her ürün yalnız BİR mağazaya yüklenir — başka mağazada açık ilanı olan ürün havuzdan düşer" },
  { text: "Prime ve pil/tehlikeli madde için henüz otomatik filtre yok", muted: true },
];

const fmtInt = (n: number) => n.toLocaleString("tr-TR");
const fmtUsd = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`);

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-700/50 bg-slate-800/30 p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-xl sm:text-2xl font-bold text-white mt-1">{value}</p>
      {sub && <p className="text-xs text-emerald-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function Bars({ rows, prefix = "" }: { rows: { label: string; count: number }[]; prefix?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-3 text-xs">
          <span className="w-16 text-slate-400 shrink-0">{prefix}{r.label}</span>
          <div className="flex-1 h-2 rounded-full bg-slate-700/50 overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500"
              initial={{ width: 0 }}
              animate={{ width: `${(r.count / max) * 100}%` }}
              transition={{ duration: 0.6, ease: "easeOut" }}
            />
          </div>
          <span className="w-14 text-right text-slate-200">{fmtInt(r.count)}</span>
        </div>
      ))}
    </div>
  );
}

export function DepotSummary() {
  const { data, error, isLoading } = useSWR<{ data: Summary }>("/api/depot/stats", fetcher, {
    revalidateOnFocus: false,
  });
  const s = data?.data;

  return (
    <Card variant="glow" className="mb-6 p-4 sm:p-6">
      <h2 className="text-lg font-bold text-white flex items-center gap-2 mb-4">
        <Boxes className="h-5 w-5 text-violet-400" /> Depoda ne var
      </h2>

      {isLoading && <p className="text-slate-400 text-sm">Yükleniyor…</p>}
      {error && <p className="text-amber-300 text-sm">Depo özeti alınamadı: {error.message}</p>}

      {s && (
        <div className="space-y-5">
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Yüklenmeye hazır ürün"
              value={fmtInt(s.readyCount)}
              sub={s.todayCount > 0 ? `bugün +${fmtInt(s.todayCount)}` : undefined}
            />
            <Tile label="Ortalama Amazon fiyatı" value={fmtUsd(s.avgPrice)} />
            <Tile label="En düşük fiyat" value={fmtUsd(s.minPrice)} />
            <Tile label="Pazar" value={s.market} sub="kaynak Amazon pazarın" />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold text-slate-200 mb-2">Fiyat dağılımı (Amazon maliyeti)</p>
              <Bars rows={s.priceBands} prefix="$" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-200 mb-2 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-violet-400" /> Talep kanıtı (rakiplerde satılan adet)
              </p>
              <Bars
                rows={[
                  { label: "100+", count: s.demand.sold100 },
                  { label: "500+", count: s.demand.sold500 },
                  { label: "1000+", count: s.demand.sold1000 },
                ]}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-700/50 bg-slate-800/20 p-4">
            <p className="text-sm font-semibold text-slate-200 mb-2">Bu ürünler nasıl seçiliyor?</p>
            <ul className="space-y-1.5">
              {SELECTION_RULES.map((r) => (
                <li key={r.text} className={`flex items-start gap-2 text-xs ${r.muted ? "text-slate-500" : "text-slate-300"}`}>
                  <BadgeCheck className={`h-4 w-4 shrink-0 ${r.muted ? "text-slate-600" : "text-emerald-400"}`} />
                  {r.text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}
