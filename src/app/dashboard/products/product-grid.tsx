"use client";

import { Package, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { ListingStatus, PollTier, StockStatus } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface Product {
  id: string;
  asin: string;
  title: string;
  category: string;
  amazonPrice: number;
  ebayPrice: number;
  ebayFeeRate: number;
  amazonStockStatus: StockStatus;
  status: ListingStatus;
  pollTier: PollTier;
  lastScrapedAt: string;
}

export type GridProduct = Product & { imageUrl?: string | null };

const STOCK = {
  in_stock: ["active", "Bol Stok"],
  low: ["paused", "Az Kaldı"],
  out: ["out", "Tükendi"],
  unknown: ["out", "Bilinmiyor"],
} as const;
const STATUS = { active: "active", paused: "paused", ended: "out" } as const;

// Kâr oranı: satış - Amazon - (komisyon + 0.40), satışa oranla.
const profitPct = (p: Product) => ((p.ebayPrice - p.amazonPrice - (p.ebayPrice * p.ebayFeeRate + 0.4)) / p.ebayPrice) * 100;
const price = (n: number | null) => (n == null ? "—" : `$${n.toFixed(2)}`);

export function ProductGrid({ products, loading, onRefresh, onDelete, onAdd }: {
  products: GridProduct[];
  loading: boolean;
  onRefresh: (id: string) => void;
  onDelete: (id: string) => void;
  onAdd: () => void;
}) {
  if (loading) {
    return (
      <div className="ln-izgara">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="shimmer h-80" />)}
      </div>
    );
  }
  if (products.length === 0) {
    return (
      <div className="ln-bos">
        <Package className="h-10 w-10" aria-hidden="true" />
        <p>Henüz ürün yok</p>
        <p className="ln-not">İlk ürününüzü ekleyerek başlayın.</p>
        <Button onClick={onAdd}><Plus className="h-4 w-4" />Ürün Ekle</Button>
      </div>
    );
  }
  return (
    <ul className="ln-izgara">
      {products.map((p, index) => {
        const pct = p.ebayPrice ? profitPct(p) : null;
        const [stockVariant, stockLabel] = STOCK[p.amazonStockStatus] ?? STOCK.unknown;
        return (
          <li key={p.id} className="ln-g-urun" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
            <div className="ln-u-foto">
              {p.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.imageUrl} alt="" loading="lazy" />
              ) : (
                <Package className="h-12 w-12" aria-hidden="true" />
              )}
              {pct !== null && (
                <span className={`ln-u-kar${pct >= 20 ? "" : pct >= 10 ? " ln-orta" : " ln-az"}`}>Kâr %{pct.toFixed(1)}</span>
              )}
            </div>
            <p className="ln-s-baslik" title={p.title}>{p.title}</p>
            <p className="ln-s-alt"><span className="font-mono">{p.asin}</span>{p.category && ` · ${p.category}`}</p>
            <dl className="ln-u-fiyat">
              <div><dt>eBay</dt><dd>{price(p.ebayPrice)}</dd></div>
              <div><dt>Amazon</dt><dd>{price(p.amazonPrice)}</dd></div>
            </dl>
            <div className="ln-s-rozet">
              <Badge variant={stockVariant}>{stockLabel}</Badge>
              <Badge variant={p.pollTier} />
              <Badge variant={STATUS[p.status]} />
              <span className="ln-s-eylem">
                <button onClick={() => onRefresh(p.id)} title="Yenile" aria-label="Yenile"><RefreshCw className="h-4 w-4" /></button>
                <button className="ln-sil" onClick={() => onDelete(p.id)} title="Sil" aria-label="Sil"><Trash2 className="h-4 w-4" /></button>
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
