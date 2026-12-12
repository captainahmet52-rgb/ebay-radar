"use client";

// eBay SATIŞ fiyatı bandı (alıcının gördüğü fiyat). Hazır bantlar + elle alt/üst sınır.

import { useEffect, useState } from "react";
import { DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";

interface Props {
  view: UploadProfileView;
  busy: boolean;
  onChange: (min: number | null, max: number | null) => void;
}

const fmt = (n: number) => n.toLocaleString("tr-TR");

function parseOrNull(v: string): number | null {
  const n = parseFloat(v.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function ProfilePriceBand({ view, busy, onChange }: Props) {
  const { ebayPriceMin: min, ebayPriceMax: max } = view.profile;
  const [minText, setMinText] = useState(min === null ? "" : String(min));
  const [maxText, setMaxText] = useState(max === null ? "" : String(max));

  useEffect(() => {
    setMinText(min === null ? "" : String(min));
    setMaxText(max === null ? "" : String(max));
  }, [min, max]);

  const minV = parseOrNull(minText);
  const maxV = parseOrNull(maxText);
  const invalid = minV !== null && maxV !== null && minV > maxV;
  const dirty = minV !== min || maxV !== max;

  return (
    <div>
      <p className="text-sm font-semibold text-slate-200 flex items-center gap-1.5 mb-1">
        <DollarSign className="h-4 w-4 text-violet-400" /> eBay satış fiyatı bandı
      </p>
      <p className="text-xs text-slate-400 mb-2">
        Alıcının eBay&apos;de göreceği fiyat. Boş bırakırsan fiyat sınırı olmaz.
      </p>

      <div className="flex flex-wrap gap-2 mb-3">
        {view.bands.map((b) => {
          const on = min === b.min && max === b.max;
          return (
            <button
              key={b.id}
              type="button"
              disabled={busy}
              onClick={() => onChange(b.min, b.max)}
              className={`rounded-lg border px-3 py-1.5 text-left transition-colors disabled:opacity-40 ${
                on ? "border-violet-500/70 bg-violet-500/15" : "border-slate-700/50 bg-slate-800/30 hover:border-violet-500/40"
              }`}
            >
              <span className="block text-sm text-slate-100">{b.label}</span>
              <span className="block text-xs text-slate-400">{fmt(b.count)} ürün</span>
            </button>
          );
        })}
        {(min !== null || max !== null) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onChange(null, null)}
            className="rounded-lg border border-slate-700/50 px-3 py-1.5 text-xs text-slate-300 hover:border-violet-500/40"
          >
            Sınırı kaldır
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="text-xs text-slate-400 block mb-1">En az ($)</label>
          <input
            inputMode="decimal"
            value={minText}
            onChange={(e) => setMinText(e.target.value)}
            className="w-24 bg-slate-800/60 border border-slate-600/60 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500"
          />
        </div>
        <div>
          <label className="text-xs text-slate-400 block mb-1">En çok ($)</label>
          <input
            inputMode="decimal"
            value={maxText}
            onChange={(e) => setMaxText(e.target.value)}
            className="w-24 bg-slate-800/60 border border-slate-600/60 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500"
          />
        </div>
        <Button size="sm" onClick={() => onChange(minV, maxV)} disabled={busy || invalid || !dirty}>
          Aralığı uygula
        </Button>
      </div>
      {invalid && <p className="text-xs text-amber-300 mt-1">En az fiyat, en çok fiyattan büyük olamaz.</p>}

      <p className="text-xs text-slate-500 mt-3 leading-relaxed">{view.formulaTr}</p>
    </div>
  );
}
