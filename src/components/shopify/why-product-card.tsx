"use client";

import { useState } from "react";
import { Lightbulb, X } from "lucide-react";
import { SHOPIFY_ACCENT } from "@/components/shopify/shared";
import type { DemandEvidence, ProfitBreakdown } from "@/lib/shopify/why-product";

export interface WhyProduct {
  evidence: DemandEvidence[];
  supply: string;
  profit: ProfitBreakdown;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

/** Depo kartında "Neden bu ürün?" — tıklayınca talep kanıtı + kâr dökümü açılır. */
export function WhyProductButton({ why }: { why: WhyProduct }) {
  const [open, setOpen] = useState(false);
  const hasEvidence = why.evidence.length > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 self-start inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2.5 py-1.5 sm:px-2 sm:py-0.5"
        style={{ color: SHOPIFY_ACCENT, border: `1px solid ${SHOPIFY_ACCENT}44`, background: `${SHOPIFY_ACCENT}12` }}
      >
        <Lightbulb className="h-3 w-3" />
        {hasEvidence ? `Neden bu ürün? · ${why.evidence.length} reklam kanıtı` : "Neden bu ürün?"}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Neden bu ürün?"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/10 p-5 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="font-bold flex items-center gap-2">
                <Lightbulb className="h-4 w-4" style={{ color: SHOPIFY_ACCENT }} /> Neden bu ürün?
              </p>
              <button onClick={() => setOpen(false)} className="text-slate-500 hover:text-white p-2 -m-2" aria-label="Kapat">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-4">Talep kanıtı</p>
            {hasEvidence ? (
              <ul className="mt-2 space-y-2">
                {why.evidence.map((e, i) => (
                  <li key={i} className="rounded-xl bg-white/5 border border-white/5 p-2.5">
                    <p className="text-xs font-semibold">{e.source}</p>
                    <p className="text-[11px]" style={{ color: SHOPIFY_ACCENT }}>{e.strength}</p>
                    {e.text && <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">&ldquo;{e.text}&rdquo;</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400 mt-2">
                Bu ürün reklam sinyalinden değil, Radar&apos;ın satış verisi taramasından geldi.
              </p>
            )}

            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-4">Tedarik</p>
            <p className="text-xs text-slate-300 mt-1">{why.supply}</p>

            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-4">Satış başına kâr</p>
            <table className="mt-2 w-full text-xs">
              <tbody>
                <Row label="Satış fiyatı" value={usd(why.profit.salePriceUsd)} />
                <Row label="Ürün + kargo" value={`− ${usd(why.profit.productAndShippingUsd)}`} />
                <Row label="Ödeme komisyonu" value={`− ${usd(why.profit.paymentFeeUsd)}`} />
                <Row
                  label={why.profit.adCostIsEstimate ? "Reklam (tahmini)" : "Reklam (gerçek)"}
                  value={`− ${usd(why.profit.adCostUsd)}`}
                />
                <tr className="border-t border-white/10">
                  <td className="pt-2 font-bold">Net kâr</td>
                  <td className="pt-2 text-right font-black" style={{ color: SHOPIFY_ACCENT }}>
                    {usd(why.profit.netProfitUsd)} <span className="text-slate-500 font-normal">(%{why.profit.netMarginPct})</span>
                  </td>
                </tr>
              </tbody>
            </table>
            {why.profit.adCostIsEstimate && (
              <p className="text-[10px] text-slate-500 mt-2">
                Reklam maliyeti tahminidir; mağazanda satış geldikçe gerçek reklam maliyetiyle fiyat kendiliğinden güncellenir.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <tr>
      <td className="py-0.5 text-slate-400">{label}</td>
      <td className="py-0.5 text-right">{value}</td>
    </tr>
  );
}
