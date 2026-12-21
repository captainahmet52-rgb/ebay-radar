"use client";

import { useEffect, useState } from "react";
import { EtsyReady } from "@/components/etsy/shared";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { cn } from "@/lib/utils";
import type { EtsyProduct } from "@/types/etsyflow";
import type { CatalogPricingResponse } from "@/app/api/etsy/catalog-pricing/route";
import { estimateEtsyCatalogProfit } from "@/lib/etsy/catalog-profit";

// Referans görseller — henüz gerçek ürün üretilmemişken fallback (etsyflow-project/Categories.jsx'ten)
const REF: Record<string, string> = {
  "Crochet:Anahtarlık": "https://i.imgur.com/Unl1YIx.png",
  "Crochet:Amigurumi": "https://i.imgur.com/piIES0A.jpeg",
  "Crochet:Dönence": "https://i.imgur.com/OhQUVC0.png",
  "Punch Needle:Tek Taraflı Anahtarlık": "https://i.imgur.com/BylRW0J.jpeg",
  "Punch Needle:Broş": "https://i.imgur.com/U6fV6RE.jpeg",
  "Punch Needle:Bardak altlığı": "https://i.imgur.com/jlSdh1P.jpeg",
  "Punch Needle:Mousepad": "https://i.imgur.com/ksxNcs6.jpeg",
  "Punch Needle:Yastık kılıfı": "https://i.imgur.com/U8xprZx.jpeg",
  "Tshirt:POD tasarımları": "https://i.imgur.com/I8XJvng.png",
  "Cam Saat:Farklı temalı iç tasarımlar": "https://i.imgur.com/VeEmrsh.jpeg",
  "Metal Wall Art:Metal Pano": "https://i.imgur.com/RHuivHX.jpeg",
};

/** EtsyFlow'un kendi Katalog sayfası (KODLAR/etsyflow-project/src/pages/dashboard/Categories.jsx) baz alındı. */
export default function EtsyKategorilerPage() {
  const [activeName, setActiveName] = useState(ETSY_CATALOG[0].name);
  const [productQuery, setProductQuery] = useState("");
  const [pricing, setPricing] = useState<CatalogPricingResponse | null>(null);
  const [pricingError, setPricingError] = useState(false);
  const activeCategory = ETSY_CATALOG.find((c) => c.name === activeName) ?? ETSY_CATALOG[0];
  const activeCount = activeCategory.subCategories.filter((name) => {
    const entry = pricing?.prices[`${activeCategory.name}:${name}`];
    return (entry?.priceTry ?? 0) > 0 || (entry?.priceUsd ?? 0) > 0;
  }).length;
  const visibleProducts = activeCategory.subCategories.filter((name) =>
    name.toLocaleLowerCase("tr-TR").includes(productQuery.trim().toLocaleLowerCase("tr-TR"))
  );

  useEffect(() => {
    fetch("/api/etsy/catalog-pricing")
      .then((r) => { if (!r.ok) throw new Error("Katalog fiyatları alınamadı"); return r.json(); })
      .then((d: CatalogPricingResponse) => setPricing(d))
      .catch(() => setPricingError(true));
  }, []);

  return (
    <EtsyReady>
      {(data) => {
        const productsIn = (category: string, sub: string) =>
          data.products.filter((p) => p.category === category && p.sub_category === sub);

        return (
          <div className="flex flex-col lg:flex-row lg:-m-8 lg:min-h-[calc(100vh-0px)]">
            {/* İç Sidebar */}
            <aside className="flex lg:block gap-2 lg:gap-0 overflow-x-auto lg:overflow-visible w-full lg:w-[200px] flex-shrink-0 lg:border-r border-slate-800 pt-2 pb-3 lg:pt-5 lg:pb-6 px-0 lg:px-3">
              <p className="hidden lg:block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3 px-2">
                Alt Kategoriler
              </p>
              {ETSY_CATALOG.map((cat) => {
                const active = activeName === cat.name;
                return (
                  <button
                    key={cat.name}
                    onClick={() => { setActiveName(cat.name); setProductQuery(""); }}
                    className={cn(
                      "flex items-center justify-between flex-shrink-0 whitespace-nowrap lg:whitespace-normal lg:w-full px-3 py-2.5 rounded-lg text-sm font-medium transition lg:mb-0.5 text-left",
                      active
                        ? "bg-[#f1641e]/10 text-[#f1641e] lg:border-l-2 border-[#f1641e]"
                        : "text-slate-400 hover:text-slate-300 hover:bg-slate-900"
                    )}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <span>{cat.icon}</span>
                      {cat.name}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-bold px-1.5 py-0.5 rounded-full ml-2 flex-shrink-0",
                        active ? "bg-[#f1641e] text-[#0c0a09]" : "bg-slate-800 text-slate-500"
                      )}
                    >
                      {cat.subCategories.length}
                    </span>
                  </button>
                );
              })}
            </aside>

            {/* Ana İçerik */}
            <div className="flex-1 min-w-0 pt-2 lg:pt-5 pb-8 px-0 lg:px-6 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 sm:mb-6">
                <div className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span className="text-slate-500">Talep Üzerine Üretim</span>
                  <span className="text-slate-600">›</span>
                  <span className="font-semibold text-slate-100">{activeCategory.name}</span>
                </div>
                <span className="text-xs text-slate-500 bg-slate-900 border border-slate-800 px-3 py-1 rounded-full">
                  {activeCount} aktif / {activeCategory.subCategories.length} ürün tipi
                </span>
              </div>

              {pricingError && <p role="alert" className="mb-4 rounded-xl border border-orange-700/50 bg-orange-950/30 px-4 py-3 text-sm text-orange-200">Katalog fiyatları şu anda alınamıyor. Aktif ürün durumunu görmek için sayfayı yenile.</p>}

              {activeCategory.subCategories.length > 20 && <div className="mb-4">
                <label htmlFor="etsy-catalog-search" className="sr-only">Ürün tipi ara</label>
                <input id="etsy-catalog-search" value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="3D ürün ara..." className="w-full max-w-sm rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-stone-100 outline-none focus:border-orange-500" />
                <p className="mt-1 text-xs text-stone-500">{visibleProducts.length} ürün gösteriliyor</p>
              </div>}

              <p className="mb-4 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs leading-relaxed text-stone-300">
                ABD kargo tutarları ürün bazında tahmindir. Kazanç hesabı Listflow’daki %15 Etsy kesintisi varsayımıyla yapılır; ödeme işleme, kur çevrimi, ilan ücreti, vergi ve ek giderler gerçek kazancı değiştirebilir.
              </p>

              {!pricing && !pricingError && <p role="status" className="mb-4 text-sm text-stone-400">Katalog fiyatları yükleniyor…</p>}
              {pricing && <div key={activeName} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {visibleProducts.map((sub) => (
                  <ProductCard
                    key={sub}
                    category={activeCategory.name}
                    sub={sub}
                    products={productsIn(activeCategory.name, sub)}
                    pricing={pricing}
                  />
                ))}
              </div>}
              {visibleProducts.length === 0 && <p className="rounded-xl border border-dashed border-slate-700 p-6 text-sm text-stone-400">Aramana uygun ürün bulunamadı.</p>}
            </div>
          </div>
        );
      }}
    </EtsyReady>
  );
}

function ProductCard({
  category,
  sub,
  products,
  pricing,
}: {
  category: string;
  sub: string;
  products: EtsyProduct[];
  pricing: CatalogPricingResponse | null;
}) {
  const key = `${category}:${sub}`;
  const refImg = pricing?.prices[key]?.referenceImage ?? REF[key] ?? null;
  const img1 = category === "3D" ? refImg : products[0]?.images?.[0] ?? refImg;
  const img2 = category === "3D" ? products[0]?.images?.[0] ?? null : products[1]?.images?.[0] ?? refImg;

  const entry = pricing?.prices[key];
  const hasSalePrice = typeof entry?.priceTry === "number" || typeof entry?.priceUsd === "number";
  const salePrice = entry?.priceUsd ?? entry?.priceTry ?? 0;
  const saleCurrency = entry?.priceUsd ? "$" : "₺";
  const estimate = estimateEtsyCatalogProfit({
    salePriceUsd: entry?.priceUsd,
    costUsd: entry?.costUsd,
    shippingUsd: entry?.shippingUsd,
  });

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col hover:border-slate-700 transition-colors">
      {/* Görseller */}
      <div className="relative grid grid-cols-2 h-44">
        <ImageSlot src={img1} label="Satış" />
        <ImageSlot src={img2} label="Üretim" />
        {products.length > 0 && (
          <div className="absolute bottom-0 left-0 right-0 bg-slate-950/85 backdrop-blur-sm py-1.5 px-3 flex items-center gap-1.5">
            <span className="text-[#d65212] text-xs">◈</span>
            <span className="text-[11px] text-slate-400 font-medium">Örnek Ürünler</span>
            <span className="text-[11px] text-[#f1641e] font-bold">({products.length})</span>
          </div>
        )}
      </div>

      {/* Bilgi */}
      <div className="p-4 flex flex-col gap-3 flex-1">
        <div>
          <div className="flex items-start justify-between gap-2"><p className="text-sm font-bold text-slate-100 leading-snug">{sub}</p><span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", hasSalePrice ? "bg-emerald-500/15 text-emerald-300" : "bg-stone-700/50 text-stone-400")}>{hasSalePrice ? "Aktif" : "Pasif"}</span></div>
          <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
            <span className="text-[#d65212] text-[9px]">◆</span>
            {category}
          </p>
        </div>

        {/* Fiyat tablosu */}
        {hasSalePrice ? (
          <div className="bg-slate-950 rounded-xl p-3 space-y-1.5">
            <PriceRow label="Satış Fiyatı" value={`${saleCurrency}${salePrice.toFixed(2)}`} bold />
            <PriceRow label="Tedarikçi" value={entry?.costUsd != null ? `$${entry.costUsd.toFixed(2)}` : "Girilmedi"} muted={entry?.costUsd == null} />
            <PriceRow label="ABD kargo tahmini" value={entry?.shippingUsd != null ? `$${entry.shippingUsd.toFixed(2)}` : "Girilmedi"} muted={entry?.shippingUsd == null} />
            <PriceRow label="Etsy (%15 tahmini)" value={estimate ? `$${estimate.feeUsd.toFixed(2)}` : "—"} muted={!estimate} />
          </div>
        ) : (
          <div className="bg-slate-950 rounded-xl p-3 text-xs text-slate-500 text-center py-4">
            Fiyat henüz girilmedi · ürün pasif.
          </div>
        )}

        {/* Net Kazanç */}
        {hasSalePrice && (
          <div className={cn("mt-auto rounded-xl border px-4 py-3 flex items-center justify-between", estimate ? estimate.profitUsd >= 0 ? "bg-emerald-950/40 border-emerald-900/40" : "bg-red-950/40 border-red-900/40" : "bg-stone-900 border-stone-700")}>
            <div className="flex items-center gap-2">
              <span className={cn("text-sm font-bold", estimate && estimate.profitUsd < 0 ? "text-red-400" : "text-emerald-400")}>↗</span>
              <span className={cn("text-[11px] font-bold uppercase tracking-wide", estimate && estimate.profitUsd < 0 ? "text-red-400" : "text-emerald-500")}>Tahmini kalan</span>
            </div>
            <span className={cn("text-base font-extrabold", estimate && estimate.profitUsd < 0 ? "text-red-400" : "text-emerald-400")}>{estimate ? `$${estimate.profitUsd.toFixed(2)}` : "Hesaplanamadı"}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ImageSlot({ src, label }: { src: string | null; label: string }) {
  return (
    <div className="relative overflow-hidden bg-slate-800 border-r border-slate-700 last:border-r-0">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <span className="text-slate-600 text-2xl">◈</span>
        </div>
      )}
      <span
        className={cn(
          "absolute top-2 left-2 text-[10px] font-semibold px-2 py-0.5 rounded-full",
          label === "Satış"
            ? "bg-[#f1641e]/25 text-[#ff8a50] border border-[#f1641e]/40"
            : "bg-slate-900/80 text-slate-400 border border-slate-700/60"
        )}
      >
        {label}
      </span>
    </div>
  );
}

function PriceRow({
  label,
  value,
  bold = false,
  italic = false,
  muted = false,
}: {
  label: string;
  value: string;
  bold?: boolean;
  italic?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={cn("text-xs", bold ? "text-slate-300 font-medium" : "text-slate-500")}>{label}</span>
      <span
        className={cn(
          "text-xs",
          bold ? "text-slate-100 font-semibold" : muted ? "text-slate-500" : "text-slate-500",
          italic && "italic"
        )}
      >
        {value}
      </span>
    </div>
  );
}
