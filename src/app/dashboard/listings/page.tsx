"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import useSWR from "swr";
import { Download, Layers, Pause, Play, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { fetcher } from "@/lib/fetcher";
import type { ListingStatus } from "@/types";
import { FunnelCards } from "./funnel-cards";
import { DoctorChip } from "./doctor-chip";
import { DuplicatesCard } from "./duplicates-card";

/** Onay modunda hazırlanan ilan (henüz eBay'e gitmedi): yalnız onay listesinden yayına alınır. */
function isPendingApproval(status: string): boolean {
  return status === "pending_approval";
}

interface Listing {
  id: string;
  ebayListingId: string;
  currentPrice: number;
  currentQty: number;
  status: ListingStatus;
  publishStage?: string | null;
  lastEbayError?: string | null;
  endedReason?: string | null;
  variationGroupId?: string | null;
  variantAspects?: Record<string, string> | null;
  // Trafik (eBay Analytics, son 30 gün) + İlan Doktoru
  impressions30d?: number | null;
  views30d?: number | null;
  sales30d?: number | null;
  ctrPct?: number | null;
  trafficAt?: string | null;
  doctorAction?: string | null;
  doctorAt?: string | null;
  createdAt?: string;
  product: {
    asin: string;
    title: string;
    ebayImageStatus?: string | null;
  };
  ebayAccount: {
    ebayUserId: string;
  };
}

/** Yayın durumu rozeti: yüklendi ✓ / yükleniyor… / yüklenmedi (sebep). */
function PublishStatus({ listing }: { listing: Listing }) {
  if (listing.ebayListingId) {
    return <span className="text-xs px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-400">Yüklendi ✓</span>;
  }
  if (listing.lastEbayError?.startsWith("Görseller hazırlanıyor") || listing.product?.ebayImageStatus === "processing") {
    return (
      <span className="text-xs px-2 py-1 rounded-full bg-blue-500/15 text-blue-400" title="SharkAPI 3 yeni görsel üretiyor; hazır olunca ilan otomatik yayınlanır">
        Görseller hazırlanıyor…
      </span>
    );
  }
  if (listing.lastEbayError?.startsWith("VeRO engeli:")) {
    return (
      <span className="text-xs px-2 py-1 rounded-full bg-red-500/15 text-red-400 cursor-help" title={listing.lastEbayError}>
        VeRO engeli
      </span>
    );
  }
  if (listing.lastEbayError) {
    return (
      <span
        className="text-xs px-2 py-1 rounded-full bg-red-500/15 text-red-400 cursor-help"
        title={listing.lastEbayError}
      >
        Yüklenmedi
      </span>
    );
  }
  const inProgress = ["pending_publish", "inventory_done", "offer_created"].includes(
    listing.publishStage ?? ""
  );
  if (inProgress) {
    return <span className="text-xs px-2 py-1 rounded-full bg-blue-500/15 text-blue-400">Yükleniyor…</span>;
  }
  return <span className="text-xs text-slate-500">—</span>;
}

/** Gösterim · görüntülenme · satış (+ tıklama oranı). Veri yoksa tire. */
function TrafficCell({ listing }: { listing: Listing }) {
  if (!listing.trafficAt) return <span className="text-slate-600">—</span>;
  const ctr = listing.ctrPct != null ? ` · %${listing.ctrPct.toString().replace(".", ",")}` : "";
  return (
    <span className="text-slate-300" title="Gösterim / Görüntülenme / Satış · tıklama oranı">
      {listing.impressions30d ?? 0} / {listing.views30d ?? 0} / {listing.sales30d ?? 0}
      <span className="text-slate-500">{ctr}</span>
    </span>
  );
}

function SkeletonRow() {
  return (
    <tr>
      {Array.from({ length: 11 }).map((_, i) => (
        <td key={i} className="px-4 py-3">
          <div className="shimmer h-4 rounded w-full" />
        </td>
      ))}
    </tr>
  );
}

export default function ListingsPage() {
  const { data, isLoading, mutate } = useSWR("/api/listings", fetcher);
  const listings: Listing[] = data?.data ?? [];
  const [selected, setSelected] = useState<string[]>([]);
  const [grouping, setGrouping] = useState(false);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // Seçili ilanları (aynı ürünün renk/beden seçenekleri) tek varyasyonlu eBay ilanı yap
  const makeVariation = async () => {
    if (selected.length < 2) return;
    setGrouping(true);
    try {
      const res = await fetch("/api/ebay/variations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingIds: selected }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(j.error ?? "Varyasyon oluşturulamadı.");
        return;
      }
      const values = Object.values((j.data?.values ?? {}) as Record<string, Record<string, string>>)
        .map((v) => Object.values(v).join(" / "))
        .join(", ");
      alert(`Varyasyonlu ilan hazırlanıyor (${(j.data?.variesBy ?? []).join(" + ")}: ${values}).`);
      setSelected([]);
      mutate();
    } catch {
      alert("Varyasyon oluşturulamadı.");
    } finally {
      setGrouping(false);
    }
  };

  // Başarısız istekte sessiz kalma — kullanıcıya hata göster, sonra tazele.
  const runAction = async (url: string, method: string, failMsg: string) => {
    try {
      const res = await fetch(url, { method });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.error ?? failMsg);
        return;
      }
      mutate();
    } catch {
      alert(failMsg);
    }
  };

  const handlePause = (id: string) => runAction(`/api/listings/${id}/pause`, "PUT", "Duraklatma başarısız.");
  const handleResume = (id: string) => runAction(`/api/listings/${id}/resume`, "PUT", "Yeniden başlatma başarısız.");
  const handleDelete = (id: string) => {
    if (!confirm("Bu listeyi silmek istediğinize emin misiniz?")) return;
    runAction(`/api/listings/${id}`, "DELETE", "Silme başarısız.");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-6 max-w-7xl mx-auto"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">eBay Listeler</h1>
          <p className="text-sm text-slate-400 mt-1">
            {listings.length} aktif liste
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
        <a
          href="/api/listings/export"
          download
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 min-h-10 sm:min-h-0 text-sm font-medium border border-slate-700/50 text-slate-300 hover:text-white"
        >
          <Download className="h-4 w-4" /> CSV indir
        </a>
        <button
          onClick={makeVariation}
          disabled={selected.length < 2 || grouping}
          className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 min-h-10 sm:min-h-0 text-sm font-medium bg-violet-600 text-white disabled:opacity-40 hover:bg-violet-500 transition"
          title="Aynı ürünün renk/beden seçeneklerini seç → eBay'de tek ilan altında seçenekli yayınlanır"
        >
          <Layers className="h-4 w-4" />
          {grouping ? "Hazırlanıyor…" : `Varyasyon yap (${selected.length})`}
        </button>
        </div>
      </div>

      <FunnelCards />

      <DuplicatesCard onClosed={() => mutate()} />

      <div className="bg-slate-900/50 backdrop-blur-xl border border-slate-700/50 rounded-2xl overflow-hidden">
        {/* Mobil: kart listesi */}
        <div className="md:hidden divide-y divide-slate-700/30">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="p-4 space-y-2">
                <div className="shimmer h-4 rounded w-1/3" />
                <div className="shimmer h-4 rounded w-full" />
                <div className="shimmer h-4 rounded w-2/3" />
              </div>
            ))
          ) : listings.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-slate-400">
              Henüz liste yok. Ürünler sayfasından ürün ekleyin.
            </p>
          ) : (
            listings.map((listing) => (
              <div key={listing.id} className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label="Varyasyon için seç"
                    disabled={Boolean(listing.variationGroupId)}
                    checked={selected.includes(listing.id)}
                    onChange={() => toggle(listing.id)}
                    className="h-5 w-5 mt-0.5 accent-violet-500 flex-shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs text-violet-400 break-all">{listing.product?.asin}</p>
                    {listing.variationGroupId && (
                      <p className="text-[10px] mt-0.5 inline-flex items-center gap-1 text-violet-300">
                        <Layers className="h-3 w-3" />
                        Varyasyon{listing.variantAspects ? `: ${Object.values(listing.variantAspects).join(" / ")}` : ""}
                      </p>
                    )}
                    <p className="text-sm text-slate-300 mt-1 line-clamp-2 break-words">{listing.product?.title}</p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {isPendingApproval(listing.status) || listing.endedReason === "duplicate" ? null : listing.status === "active" ? (
                      <button
                        onClick={() => handlePause(listing.id)}
                        className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-amber-400 hover:bg-amber-500/10 transition-all"
                        title="Duraklat"
                        aria-label="Duraklat"
                      >
                        <Pause className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        onClick={() => handleResume(listing.id)}
                        className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all"
                        title="Devam Ettir"
                        aria-label="Devam Ettir"
                      >
                        <Play className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(listing.id)}
                      className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all"
                      title="Sil"
                      aria-label="Sil"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-mono font-semibold text-white">${listing.currentPrice?.toFixed(2)}</span>
                  <span className="text-slate-300">{listing.currentQty} adet</span>
                  <span className="text-slate-400 truncate max-w-full">{listing.ebayAccount?.ebayUserId}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <PublishStatus listing={listing} />
                  {isPendingApproval(listing.status) ? (
                    <Badge variant="paused">Onay bekliyor</Badge>
                  ) : (
                    <Badge variant={listing.status === "active" ? "active" : listing.status === "paused" ? "paused" : "out"}>
                      {listing.endedReason === "duplicate" ? "Çift ilan: kapatıldı" : undefined}
                    </Badge>
                  )}
                  <DoctorChip
                    status={listing.status}
                    doctorAction={listing.doctorAction}
                    doctorAt={listing.doctorAt}
                    trafficAt={listing.trafficAt}
                    sales30d={listing.sales30d}
                    createdAt={listing.createdAt}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500">Trafik (30g)</span>
                  <TrafficCell listing={listing} />
                </div>
                {listing.ebayListingId && (
                  <p className="font-mono text-[11px] text-slate-500 break-all">eBay ID: {listing.ebayListingId}</p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Masaüstü: tablo */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-700/50 bg-slate-900/60">
                {["", "Ürün", "eBay Fiyatı", "Adet", "Yayın", "Durum", "Trafik (30g)", "Doktor", "eBay Mağaza", "eBay ID", "Eylemler"].map(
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
              {isLoading
                ? Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
                : listings.length === 0
                ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-16 text-center text-slate-400">
                      Henüz liste yok. Ürünler sayfasından ürün ekleyin.
                    </td>
                  </tr>
                )
                : listings.map((listing, index) => (
                  <motion.tr
                    key={listing.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className="group hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="Varyasyon için seç"
                        disabled={Boolean(listing.variationGroupId)}
                        checked={selected.includes(listing.id)}
                        onChange={() => toggle(listing.id)}
                        className="h-4 w-4 accent-violet-500"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-violet-400">{listing.product?.asin}</p>
                      {listing.variationGroupId && (
                        <p className="text-[10px] mt-0.5 inline-flex items-center gap-1 text-violet-300">
                          <Layers className="h-3 w-3" />
                          Varyasyon{listing.variantAspects ? `: ${Object.values(listing.variantAspects).join(" / ")}` : ""}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-400 mt-0.5 max-w-[200px] truncate">
                        {listing.product?.title}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-white font-mono font-semibold text-xs">
                      ${listing.currentPrice?.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-slate-300 text-xs">
                      {listing.currentQty} adet
                    </td>
                    <td className="px-4 py-3">
                      <PublishStatus listing={listing} />
                    </td>
                    <td className="px-4 py-3">
                      {isPendingApproval(listing.status) ? (
                        <Badge variant="paused">Onay bekliyor</Badge>
                      ) : (
                        <Badge variant={listing.status === "active" ? "active" : listing.status === "paused" ? "paused" : "out"}>
                      {listing.endedReason === "duplicate" ? "Çift ilan: kapatıldı" : undefined}
                    </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <TrafficCell listing={listing} />
                    </td>
                    <td className="px-4 py-3">
                      <DoctorChip
                        status={listing.status}
                        doctorAction={listing.doctorAction}
                        doctorAt={listing.doctorAt}
                        trafficAt={listing.trafficAt}
                        sales30d={listing.sales30d}
                        createdAt={listing.createdAt}
                      />
                    </td>
                    <td className="px-4 py-3 text-slate-300 text-xs">
                      {listing.ebayAccount?.ebayUserId}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-slate-500">{listing.ebayListingId}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {isPendingApproval(listing.status) ? (
                          <span className="px-1.5 text-[11px] text-amber-300" title="Oto-Yükleme sayfasındaki onay listesinden onayla">
                            Onay bekliyor
                          </span>
                        ) : listing.endedReason === "duplicate" ? null : listing.status === "active" ? (
                          <button
                            onClick={() => handlePause(listing.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-amber-500/10 transition-all"
                            title="Duraklat"
                          >
                            <Pause className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleResume(listing.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all"
                            title="Devam Ettir"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(listing.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all"
                          title="Sil"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </motion.tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
