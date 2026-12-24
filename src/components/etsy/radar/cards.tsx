import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { MapPin, Package, Star } from "lucide-react";
import type { RadarProduct, RadarShop } from "@/types/etsy-radar";
import { isChinaCategory } from "@/lib/etsy/china-catalog";
import { MatchPanel } from "@/components/etsy/radar/match-panel";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400";

export function ProductCard({ product, category, subCategory }: { product: RadarProduct; category: string; subCategory: string }) {
  const china = isChinaCategory(product.category);
  const [matching, setMatching] = useState(false);
  const produceHref = `/etsy/stores?kategori=${encodeURIComponent(category)}&altKategori=${encodeURIComponent(subCategory)}`;
  return <><article className="min-w-0 overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-900">
    <div className="relative aspect-square overflow-hidden bg-white/[0.04]">
      {product.imageUrl ? <Image src={product.imageUrl} alt={product.title} fill sizes="(max-width: 640px) 50vw, 20vw" unoptimized className="object-cover" /> : <div className="flex h-full items-center justify-center"><Package className="h-9 w-9 text-stone-600" /></div>}
      <div className="absolute left-2 top-2 flex flex-wrap gap-1">{product.bestseller && <span className="rounded-full bg-orange-500 px-2 py-1 text-[10px] font-bold text-slate-950">Bestseller</span>}{product.popular && <span className="rounded-full border border-white/15 bg-slate-950/85 px-2 py-1 text-[10px] font-semibold text-stone-100">Popüler</span>}</div>
      {product.isAd && <span className="absolute bottom-2 right-2 rounded bg-slate-950/80 px-1.5 py-0.5 text-[9px] text-stone-300">reklam</span>}
    </div>
    <div className="flex min-w-0 flex-col p-3">
      <h2 title={product.title} className="line-clamp-2 min-h-10 text-xs font-semibold leading-5 text-stone-100">{product.title}</h2>
      <p className="mt-1 truncate text-[11px] text-stone-500">{product.shopName}</p>
      <p className="mt-2 text-sm font-bold text-orange-200">{formatPrice(product.price, product.currency)}</p>
      <p className="mt-1 flex min-h-4 items-center gap-1 text-[10px] text-stone-400">{product.rating !== null && <><Star className="h-3 w-3 fill-orange-300 text-orange-300" />{product.rating.toFixed(1)}</>}{product.reviewCount !== null && <span>({product.reviewCount.toLocaleString("tr-TR")})</span>}</p>
      <p className="mt-1 text-[10px] text-stone-500">{product.searchCount.toLocaleString("tr-TR")} aramada</p>
      <div className="mt-3 flex flex-col gap-2 border-t border-white/[0.07] pt-3">
        <a href={`https://www.etsy.com/listing/${encodeURIComponent(product.listingId)}`} target="_blank" rel="noopener noreferrer" className={`text-center text-[11px] font-semibold text-stone-300 hover:text-white ${focus}`}>{china ? "Etsy'de incele" : "Etsy'de aç"}</a>
        {china ? <button type="button" onClick={() => setMatching(true)} className={`inline-flex min-h-9 items-center justify-center rounded-lg bg-orange-500 px-2 text-center text-[11px] font-bold text-slate-950 hover:bg-orange-400 ${focus}`}>AliExpress&apos;te benzerini bul</button> : <Link href={produceHref} className={`inline-flex min-h-9 items-center justify-center rounded-lg bg-orange-500 px-2 text-center text-[11px] font-bold text-slate-950 hover:bg-orange-400 ${focus}`}>Bu türden üret</Link>}
      </div>
    </div>
  </article>
  {matching && <MatchPanel listingId={product.listingId} title={product.title} onClose={() => setMatching(false)} />}
  </>;
}

export function ShopCard({ shop }: { shop: RadarShop }) {
  return <article className="min-w-0 rounded-2xl border border-white/[0.08] bg-slate-900 p-4">
    <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="break-words text-sm font-bold text-white">{shop.shopName}</h2>{shop.youngFast && <span className="rounded-full border border-orange-300/20 bg-orange-400/10 px-2 py-1 text-[10px] font-semibold text-orange-200">Yeni ve hızlı</span>}</div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-400"><span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{shop.location ?? "—"}</span><span>Açılış: {shop.openedYear ?? "—"}</span></p>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-5"><Metric label="Toplam satış" value={shop.totalSales === null ? "—" : shop.totalSales.toLocaleString("tr-TR")} /><Metric label="Son 1 yıl" value={shop.yearSales === null ? "—" : `${shop.openedYear === new Date().getFullYear() ? "" : "~"}${shop.yearSales.toLocaleString("tr-TR")}`} /><Metric label="Günlük satış" value={shop.dailySales === null ? "Henüz ölçülmedi" : `~${shop.dailySales.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}/gün`} /><Metric label="Puan" value={shop.rating === null ? "—" : `${shop.rating.toFixed(1)} ★`} /><Metric label="Yorum" value={shop.reviewCount === null ? "—" : shop.reviewCount.toLocaleString("tr-TR")} /></div>
      </div>
      <a href={`https://www.etsy.com/shop/${encodeURIComponent(shop.shopName)}`} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-white/10 px-3 text-xs font-semibold text-stone-200 hover:border-orange-300/40 ${focus}`}>Etsy&#39;de incele</a>
    </div>
    {shop.products.filter((product) => product.imageUrl).length > 0 && <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-8">{shop.products.filter((product) => product.imageUrl).slice(0, 8).map((product) => <a key={product.listingId} href={`https://www.etsy.com/listing/${encodeURIComponent(product.listingId)}`} target="_blank" rel="noopener noreferrer" title={product.title} className={`relative aspect-square overflow-hidden rounded-lg bg-white/[0.04] ${focus}`}><Image src={product.imageUrl} alt={product.title} fill sizes="96px" unoptimized className="object-cover" /></a>)}</div>}
  </article>;
}

function Metric({ label, value }: { label: string; value: string }) { return <p className="min-w-0"><span className="block text-[10px] text-stone-500">{label}</span><span className="mt-0.5 block truncate font-semibold text-stone-200">{value}</span></p>; }
function formatPrice(price: number | null, currency: string | null) { if (price === null) return "—"; const formatted = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(price); return currency ? `${formatted} ${currency}` : formatted; }
