"use client";

import { motion, AnimatePresence } from "framer-motion";
import { RefreshCw, Trash2, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PollTier, StockStatus, ListingStatus } from "@/types";

export interface Product {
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

interface ProductTableProps {
  products: Product[];
  loading?: boolean;
  onRefresh?: (id: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onAddProduct?: () => void;
}

function SkeletonRow() {
  return (
    <tr>
      {Array.from({ length: 9 }).map((_, i) => (
        <td key={i} className="px-4 py-3">
          <div className="shimmer h-4 rounded w-full" />
        </td>
      ))}
    </tr>
  );
}

function netProfitPct(amazonPrice: number, ebayPrice: number, feeRate: number): number {
  const fee = ebayPrice * feeRate + 0.4;
  const profit = ebayPrice - amazonPrice - fee;
  return (profit / ebayPrice) * 100;
}

const stockBadgeVariant = (s: StockStatus) =>
  s === "in_stock" ? "active" : s === "low" ? "paused" : "out";
const stockLabel: Record<StockStatus, string> = {
  in_stock: "Bol Stok",
  low:      "Az Kaldı",
  out:      "Tükendi",
  unknown:  "Bilinmiyor",
};
const tierBadge = { hot: "hot", normal: "normal", dead: "dead" } as const;
const statusBadge = { active: "active", paused: "paused", ended: "out" } as const;

export function ProductTable({
  products,
  loading = false,
  onRefresh,
  onDelete,
  onAddProduct,
}: ProductTableProps) {
  const safeProducts = products.filter((product): product is Product => Boolean(product && typeof product.id === "string"));

  if (!loading && safeProducts.length === 0) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center justify-center py-20 gap-4"
      >
        <div className="w-16 h-16 rounded-2xl bg-slate-800/60 flex items-center justify-center">
          <Package className="h-8 w-8 text-slate-500" />
        </div>
        <div className="text-center">
          <p className="text-slate-300 font-medium">Henüz ürün yok</p>
          <p className="text-sm text-slate-500 mt-1">İlk ürününüzü ekleyerek başlayın.</p>
        </div>
        <Button onClick={onAddProduct} size="md">
          Ürün Ekle
        </Button>
      </motion.div>
    );
  }

  return (
    <>
    {/* Mobil: kart listesi */}
    <div className="md:hidden divide-y divide-slate-700/30">
      {loading
        ? Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="p-4 space-y-2">
              <div className="shimmer h-4 rounded w-1/3" />
              <div className="shimmer h-4 rounded w-full" />
              <div className="shimmer h-4 rounded w-2/3" />
            </div>
          ))
        : safeProducts.map((p) => {
            const profitPct = netProfitPct(p.amazonPrice, p.ebayPrice, p.ebayFeeRate);
            return (
              <div key={p.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="inline-block font-mono text-xs text-violet-400 bg-violet-500/10 px-2 py-1 rounded-lg">
                      {p.asin}
                    </span>
                    <p className="text-slate-200 text-sm mt-2 line-clamp-2 break-words">{p.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">{p.category}</p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {onRefresh && (
                      <button
                        onClick={() => onRefresh(p.id)}
                        className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
                        title="Yenile"
                        aria-label="Yenile"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                    )}
                    {onDelete && (
                      <button
                        onClick={() => onDelete(p.id)}
                        className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all"
                        title="Sil"
                        aria-label="Sil"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Amazon</p>
                    <p className="font-mono text-slate-300">${p.amazonPrice.toFixed(2)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">eBay</p>
                    <p className="font-mono font-semibold text-white">${p.ebayPrice.toFixed(2)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Kâr</p>
                    <p
                      className={cn(
                        "font-semibold",
                        profitPct >= 20 ? "text-emerald-400" : profitPct >= 10 ? "text-amber-400" : "text-red-400"
                      )}
                    >
                      %{profitPct.toFixed(1)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={stockBadgeVariant(p.amazonStockStatus)}>
                    {stockLabel[p.amazonStockStatus]}
                  </Badge>
                  <Badge variant={tierBadge[p.pollTier]} />
                  <Badge variant={statusBadge[p.status]} />
                </div>
              </div>
            );
          })}
    </div>

    {/* Masaüstü: tablo */}
    <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-700/50">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-700/50 bg-slate-900/60">
            {["ASIN", "Başlık", "Amazon $", "eBay $", "Kâr %", "Stok", "Tier", "Durum", "Eylemler"].map(
              (col) => (
                <th
                  key={col}
                  className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap"
                >
                  {col}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-700/30">
          {loading
            ? Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
            : safeProducts.map((p, index) => {
                const profitPct = netProfitPct(p.amazonPrice, p.ebayPrice, p.ebayFeeRate);
                return (
                  <motion.tr
                    key={p.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className={cn(
                      "group transition-all duration-200",
                      "hover:bg-white/[0.02] hover:shadow-lg hover:shadow-violet-500/5"
                    )}
                  >
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-violet-400 bg-violet-500/10 px-2 py-1 rounded-lg">
                        {p.asin}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-[200px]">
                      <p className="text-slate-200 truncate text-xs">{p.title}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{p.category}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-300 font-mono text-xs">
                      ${p.amazonPrice.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-white font-mono text-xs font-semibold">
                      ${p.ebayPrice.toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "text-xs font-semibold",
                          profitPct >= 20 ? "text-emerald-400" : profitPct >= 10 ? "text-amber-400" : "text-red-400"
                        )}
                      >
                        %{profitPct.toFixed(1)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={stockBadgeVariant(p.amazonStockStatus)}>
                        {stockLabel[p.amazonStockStatus]}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={tierBadge[p.pollTier]} />
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={statusBadge[p.status]} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {onRefresh && (
                          <button
                            onClick={() => onRefresh(p.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
                            title="Yenile"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {onDelete && (
                          <button
                            onClick={() => onDelete(p.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all"
                            title="Sil"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </motion.tr>
                );
              })}
        </tbody>
      </table>
    </div>
    </>
  );
}
