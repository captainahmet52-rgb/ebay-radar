"use client";

import { useState } from "react";
import useSWRInfinite from "swr/infinite";
import { motion } from "framer-motion";
import { Activity, ArrowDownRight, ArrowUpRight, PackageCheck, PackageX, ShoppingBag, Info } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import { cn, formatDate } from "@/lib/utils";
import { EVENT_TYPE_LABEL, type EventFilter, type ListingEventType } from "@/lib/listing-events-core";

interface EventItem {
  id: string;
  type: ListingEventType;
  oldValue: number | null;
  newValue: number | null;
  detail: string | null;
  createdAt: string;
  listing: { id: string; ebayListingId: string | null; product: { title: string | null; asin: string } } | null;
}

interface Counters {
  onSale: number;
  outOfStock: number;
  priceUp30d: number;
  priceDown30d: number;
}

interface LogPage {
  data: EventItem[];
  meta: { nextCursor: string | null; counters: Counters | null };
}

const CHIPS: Array<{ key: EventFilter; label: string }> = [
  { key: "all", label: "Hepsi" },
  { key: "price", label: "Fiyat" },
  { key: "out", label: "Stok bitti" },
  { key: "back", label: "Stok geldi" },
];

const TYPE_STYLE: Record<ListingEventType, { cls: string; Icon: typeof Activity }> = {
  price_up: { cls: "bg-emerald-500/15 text-emerald-300", Icon: ArrowUpRight },
  price_down: { cls: "bg-amber-500/15 text-amber-300", Icon: ArrowDownRight },
  out_of_stock: { cls: "bg-red-500/15 text-red-300", Icon: PackageX },
  back_in_stock: { cls: "bg-blue-500/15 text-blue-300", Icon: PackageCheck },
  removed: { cls: "bg-red-500/15 text-red-300", Icon: PackageX },
  limit_block: { cls: "bg-slate-500/15 text-slate-300", Icon: Info },
};

const money = (n: number | null) => (n == null ? "—" : `$${n.toFixed(2)}`);

export default function StockLogPage() {
  const [filter, setFilter] = useState<EventFilter>("all");
  const { data, size, setSize, isLoading, isValidating, error } = useSWRInfinite<LogPage>(
    (idx, prev) => {
      if (prev && !prev.meta.nextCursor) return null;
      return `/api/stock-log?filter=${filter}${idx > 0 && prev ? `&cursor=${prev.meta.nextCursor}` : ""}`;
    },
    fetcher,
    { revalidateFirstPage: true }
  );

  const items = (data ?? []).flatMap((p) => p.data);
  const counters = data?.[0]?.meta.counters ?? null;
  const hasMore = Boolean(data && data[data.length - 1]?.meta.nextCursor);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Activity className="h-6 w-6 text-violet-400" /> Stok &amp; Fiyat
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Amazon&apos;daki değişimlerin eBay ilanlarına yansıması: fiyat ayarları ve stok durumu. Kayıtlar 90 gün saklanır.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Counter label="Şu an satışta" value={counters?.onSale} Icon={ShoppingBag} tone="text-emerald-300" />
        <Counter label="Stok yok" value={counters?.outOfStock} Icon={PackageX} tone="text-red-300" />
        <Counter label="Son 30 gün fiyat arttı" value={counters?.priceUp30d} Icon={ArrowUpRight} tone="text-emerald-300" />
        <Counter label="Son 30 gün fiyat düştü" value={counters?.priceDown30d} Icon={ArrowDownRight} tone="text-amber-300" />
      </div>

      <div className="flex flex-wrap gap-2">
        {CHIPS.map((c) => (
          <button
            key={c.key}
            onClick={() => {
              setFilter(c.key);
              setSize(1);
            }}
            className={cn(
              "px-3.5 py-2 sm:py-1.5 rounded-full text-sm font-medium border transition-colors",
              filter === c.key
                ? "bg-violet-600/20 border-violet-500/40 text-violet-200"
                : "border-slate-700/50 text-slate-400 hover:text-white hover:bg-white/5"
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      {error ? (
        <Card className="p-6 text-sm text-red-300">Kayıtlar yüklenemedi. Sayfayı yenile.</Card>
      ) : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="shimmer h-14 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="p-6 sm:p-10 text-center">
          <Activity className="h-10 w-10 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-300 font-medium">Henüz kayıt yok</p>
          <p className="text-sm text-slate-500 mt-1">Bir ilanın fiyatı veya stoğu değişince burada görünür.</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map((e) => (
            <EventRow key={e.id} e={e} />
          ))}
          {hasMore && (
            <div className="text-center pt-2">
              <Button variant="ghost" onClick={() => setSize(size + 1)} loading={isValidating}>
                Daha fazla yükle
              </Button>
            </div>
          )}
        </div>
      )}

      <Card className="p-4 text-xs text-slate-400 space-y-1.5">
        <p className="text-sm font-semibold text-white flex items-center gap-1.5">
          <Info className="h-4 w-4 text-violet-400" /> Değişiklik türleri
        </p>
        <p>
          <span className="text-emerald-300 font-medium">Fiyat arttı / düştü:</span> Amazon fiyatı değişti, eBay fiyatı marjına göre
          yeniden hesaplandı (önemsiz oynamalar kaydedilmez).
        </p>
        <p>
          <span className="text-red-300 font-medium">Stok bitti:</span> Amazon&apos;da tükendi ya da çok az kaldı; ilan satılmasın diye
          adedi 0&apos;a çekildi (silinmez, duraklatılır).
        </p>
        <p>
          <span className="text-blue-300 font-medium">Stok geldi:</span> Ürün tekrar stokta; fiyat yeniden hesaplanıp ilan açıldı.
        </p>
        <p>
          <span className="text-slate-300 font-medium">Amazon&apos;dan kalktı / Limit engeli:</span> Ürün sayfası kalktıysa ya da eBay
          limiti yüklemeyi durdurduysa kaydedilir.
        </p>
      </Card>
    </div>
  );
}

function Counter({ label, value, Icon, tone }: { label: string; value: number | undefined; Icon: typeof Activity; tone: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <Icon className={cn("h-4 w-4", tone)} /> {label}
      </div>
      <p className={cn("text-xl sm:text-2xl font-bold mt-1", tone)}>{value == null ? "—" : value.toLocaleString("tr-TR")}</p>
    </Card>
  );
}

function EventRow({ e }: { e: EventItem }) {
  const { cls, Icon } = TYPE_STYLE[e.type] ?? TYPE_STYLE.limit_block;
  const isPrice = e.type === "price_up" || e.type === "price_down";
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="p-3 flex flex-wrap items-center gap-3">
        <span className={cn("inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full whitespace-nowrap", cls)}>
          <Icon className="h-3 w-3" /> {EVENT_TYPE_LABEL[e.type] ?? e.type}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-white truncate">{e.listing ? e.listing.product.title ?? e.listing.product.asin : "İlan silinmiş"}</p>
          <p className="text-xs text-slate-500">
            {e.listing?.product.asin && <span className="font-mono">{e.listing.product.asin}</span>}
            {e.listing?.ebayListingId && <> · eBay #{e.listing.ebayListingId}</>}
          </p>
        </div>
        {isPrice ? (
          <span className="text-sm text-slate-200 whitespace-nowrap">
            {money(e.oldValue)} <span className="text-slate-500">→</span> {money(e.newValue)}
          </span>
        ) : e.type === "out_of_stock" || e.type === "back_in_stock" ? (
          <span className="text-sm text-slate-300 whitespace-nowrap">
            adet {e.oldValue ?? "?"} <span className="text-slate-500">→</span> {e.newValue ?? "?"}
          </span>
        ) : null}
        <span className="text-xs text-slate-500 whitespace-nowrap">{formatDate(e.createdAt)}</span>
      </Card>
    </motion.div>
  );
}
