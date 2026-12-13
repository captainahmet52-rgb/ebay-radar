"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { SHOPIFY_ACCENT } from "@/components/shopify/shared";
import type { SourcingState, SupplierOption } from "@/lib/cj/sourcing-view";

interface SuppliersView {
  options: SupplierOption[];
  sourcing: SourcingState;
  canRequest: boolean;
}

const PROVIDER_NAME: Record<SupplierOption["provider"], string> = {
  aliexpress: "AliExpress",
  cj: "CJ Dropshipping",
};

const STOCK_TEXT: Record<string, { label: string; color: string }> = {
  in_stock: { label: "Stokta", color: "#22c55e" },
  low: { label: "Az stok", color: "#f59e0b" },
  out: { label: "Stok yok", color: "#ef4444" },
};

const SOURCING_TEXT: Record<SourcingState, string> = {
  none: "CJ'de henüz aranmadı. Aratırsan bulunduğunda yedek tedarikçi olarak eklenir — AliExpress'te stok biterse mağazan CJ'den satmaya devam eder.",
  queued: "CJ'de arama sırada — birkaç dakika içinde gönderilir.",
  searching: "CJ bu ürünü arıyor (genelde 1-3 gün). Bulununca burada görünür.",
  found: "CJ'de bulundu.",
  not_found: "CJ bu ürünü bulamadı. İstersen tekrar aratabilirsin.",
};

const COUNTRY_TEXT: Record<string, string> = { US: "ABD deposu", CN: "Çin deposu" };

/** Ürünlerim → ürün altı "Tedarikçiler" paneli: seçenekler + CJ'de arama isteği. */
export function SuppliersPanel({ listingId }: { listingId: string }) {
  const [view, setView] = useState<SuppliersView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      const res = await fetch(`/api/shopify/listings/${listingId}/suppliers`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error ?? "Tedarikçiler yüklenemedi"); return; }
      setView(j);
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    }
  }, [listingId]);

  useEffect(() => { void load(); }, [load]);

  async function requestSourcing() {
    setBusy(true); setErr("");
    try {
      const res = await fetch(`/api/shopify/listings/${listingId}/suppliers`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error ?? "Arama başlatılamadı"); return; }
      if (j.options) setView(j);
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return (
      <div className="px-4 pb-4 text-xs text-slate-400 flex items-center gap-2">
        {err ? <span className="text-red-400">{err}</span> : <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Yükleniyor…</>}
      </div>
    );
  }

  return (
    <div className="px-4 pb-4 space-y-2">
      {view.options.map((o) => <SupplierRow key={o.id ?? o.provider} option={o} />)}

      {view.sourcing !== "found" && (
        <div className="rounded-xl p-3 text-xs text-slate-400 leading-relaxed"
          style={{ background: "rgba(255,255,255,0.02)", border: "1px dashed rgba(255,255,255,0.1)" }}>
          <p>{SOURCING_TEXT[view.sourcing]}</p>
          {view.canRequest && (
            <button
              onClick={requestSourcing}
              disabled={busy}
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg px-3 py-2 disabled:opacity-50"
              style={{ background: `${SHOPIFY_ACCENT}1a`, border: `1px solid ${SHOPIFY_ACCENT}33`, color: SHOPIFY_ACCENT }}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              CJ&apos;de Ara
            </button>
          )}
        </div>
      )}
      {err && <p className="text-xs text-red-400">{err}</p>}
    </div>
  );
}

function SupplierRow({ option: o }: { option: SupplierOption }) {
  const stock = STOCK_TEXT[o.stockStatus] ?? STOCK_TEXT.out;
  const details = [
    o.fromCountryCode ? COUNTRY_TEXT[o.fromCountryCode] ?? `${o.fromCountryCode} deposu` : null,
    o.shippingDays ? `${o.shippingDays} gün teslim` : null,
    o.stale ? "bilgi güncelleniyor" : null,
  ].filter(Boolean);

  return (
    <div className="rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3"
      style={{
        background: "rgba(255,255,255,0.025)",
        border: `1px solid ${o.active ? `${SHOPIFY_ACCENT}55` : "rgba(255,255,255,0.07)"}`,
      }}>
      <div className="min-w-0">
        <p className="text-xs font-bold flex flex-wrap items-center gap-2">
          {PROVIDER_NAME[o.provider]}
          {o.active && (
            <span className="text-[10px] font-bold rounded-full px-2 py-0.5"
              style={{ color: SHOPIFY_ACCENT, border: `1px solid ${SHOPIFY_ACCENT}55`, background: `${SHOPIFY_ACCENT}14` }}>
              Şu an bundan satılıyor
            </span>
          )}
        </p>
        {details.length > 0 && <p className="text-[11px] text-slate-500 mt-0.5">{details.join(" · ")}</p>}
      </div>
      <div className="sm:text-right sm:flex-shrink-0">
        <p className="text-sm font-black">{o.totalUsd !== null ? `$${o.totalUsd.toFixed(2)}` : "—"}</p>
        <p className="text-[10px] text-slate-500">
          {o.costUsd !== null ? `ürün $${o.costUsd.toFixed(2)} + kargo $${(o.shippingUsd ?? 0).toFixed(2)}` : "maliyet bilinmiyor"}
        </p>
        <p className="text-[10px] font-medium mt-0.5" style={{ color: stock.color }}>
          {stock.label}{o.stockQty !== null && o.stockQty > 0 ? ` · ${o.stockQty} adet` : ""}
        </p>
      </div>
    </div>
  );
}
