"use client";

import { useState } from "react";
import useSWR from "swr";
import { Download, Layers, Package, Pause, Play, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { fetcher } from "@/lib/fetcher";
import { storeName } from "@/lib/store-name";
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
    imageUrl?: string | null;
    amazonPrice?: number | null;
  };
  ebayAccount: {
    ebayUserId: string;
    ebayUsername?: string | null;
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
  return null;
}

/** Gösterim · görüntülenme · satış (+ tıklama oranı). Veri yoksa tire. */
function TrafficCell({ listing }: { listing: Listing }) {
  if (!listing.trafficAt) return <span className="text-slate-400">—</span>;
  const ctr = listing.ctrPct != null ? ` · %${listing.ctrPct.toString().replace(".", ",")}` : "";
  return (
    <span className="text-slate-300" title="Gösterim / Görüntülenme / Satış · tıklama oranı">
      {listing.impressions30d ?? 0} / {listing.views30d ?? 0} / {listing.sales30d ?? 0}
      <span className="text-slate-500">{ctr}</span>
    </span>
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

  const waiting = (l: Listing) => isPendingApproval(l.status) || !l.ebayListingId;
  const total: number = data?.meta?.total ?? listings.length;
  const summary = [
    { key: "toplam", label: "Toplam ilan", value: total },
    { key: "yayin", label: "Yayında", value: listings.filter((l) => !waiting(l) && l.status === "active").length },
    { key: "duran", label: "Duran", value: listings.filter((l) => !waiting(l) && l.status === "paused").length },
    { key: "bekleyen", label: "Bekleyen", value: listings.filter(waiting).length },
  ];

  return (
    <div className="ln-ilan space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="ln-baslik">eBay Listeler</h1>
        <div className="flex flex-col gap-2 sm:flex-row">
          <a href="/api/listings/export" download className="ln-hap">
            <Download className="h-4 w-4" /> CSV indir
          </a>
          <button
            onClick={makeVariation}
            disabled={selected.length < 2 || grouping}
            className="ln-hap ln-hap-ana"
            title="Aynı ürünün renk/beden seçeneklerini seç → eBay'de tek ilan altında seçenekli yayınlanır"
          >
            <Layers className="h-4 w-4" />
            {grouping ? "Hazırlanıyor…" : `Varyasyon yap (${selected.length})`}
          </button>
        </div>
      </div>

      <div>
        <dl className="ln-g-sayilar">
          {summary.map((item) => (
            <div key={item.key} className={`ln-g-sayi ln-g-sayi-${item.key}`}>
              <dt>{item.label}</dt>
              <dd>{isLoading ? "—" : item.value.toLocaleString("tr-TR")}</dd>
            </div>
          ))}
        </dl>
        {total > listings.length && (
          <p className="ln-not">Yayında, duran ve bekleyen sayıları aşağıdaki son {listings.length} ilandan.</p>
        )}
      </div>

      <FunnelCards />

      <DuplicatesCard onClosed={() => mutate()} />

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="shimmer h-32" />)}
        </div>
      ) : listings.length === 0 ? (
        <div className="ln-bos">
          <Package className="h-10 w-10" aria-hidden="true" />
          <p>Henüz liste yok. Ürünler sayfasından ürün ekleyin.</p>
        </div>
      ) : (
        <ul className="ln-satirlar">
          {listings.map((listing, index) => (
            <li
              key={listing.id}
              className={`ln-satir${selected.includes(listing.id) ? " ln-secili" : ""}`}
              style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
            >
              <label className="ln-s-sec">
                <input
                  type="checkbox"
                  aria-label="Varyasyon için seç"
                  disabled={Boolean(listing.variationGroupId)}
                  checked={selected.includes(listing.id)}
                  onChange={() => toggle(listing.id)}
                />
              </label>
              <div className="ln-s-foto">
                {listing.product?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={listing.product.imageUrl} alt="" loading="lazy" />
                ) : (
                  <Package className="h-8 w-8" aria-hidden="true" />
                )}
              </div>
              <div className="ln-s-ad">
                <p className="ln-s-baslik" title={listing.product?.title}>{listing.product?.title}</p>
                <p className="ln-s-alt">
                  <span className="font-mono">{listing.product?.asin}</span> · {listing.ebayAccount ? storeName(listing.ebayAccount) : "—"}
                  {listing.ebayListingId && <> · eBay ID <span className="font-mono">{listing.ebayListingId}</span></>}
                </p>
                {listing.variationGroupId && (
                  <p className="ln-s-alt inline-flex items-center gap-1">
                    <Layers className="h-3 w-3" />
                    Varyasyon{listing.variantAspects ? `: ${Object.values(listing.variantAspects).join(" / ")}` : ""}
                  </p>
                )}
                <div className="ln-s-rozet" key={listing.status}>
                  {isPendingApproval(listing.status) ? (
                    <span title="Oto-Yükleme sayfasındaki onay listesinden onayla">
                      <Badge variant="paused">Onay bekliyor</Badge>
                    </span>
                  ) : (
                    <Badge variant={listing.status === "active" ? "active" : listing.status === "paused" ? "paused" : "out"}>
                      {listing.endedReason === "duplicate" ? "Çift ilan: kapatıldı" : undefined}
                    </Badge>
                  )}
                  <PublishStatus listing={listing} />
                  <DoctorChip
                    status={listing.status}
                    doctorAction={listing.doctorAction}
                    doctorAt={listing.doctorAt}
                    trafficAt={listing.trafficAt}
                    sales30d={listing.sales30d}
                    createdAt={listing.createdAt}
                  />
                </div>
              </div>
              <div className="ln-s-para">
                <p className="ln-s-fiyat">${listing.currentPrice?.toFixed(2)}</p>
                {listing.product?.amazonPrice != null && <p>Amazon ${listing.product.amazonPrice.toFixed(2)}</p>}
                <p>{listing.currentQty} adet</p>
              </div>
              <div className="ln-s-trafik">
                <span>Trafik (30g)</span>
                <TrafficCell listing={listing} />
              </div>
              <div className="ln-s-eylem">
                {isPendingApproval(listing.status) || listing.endedReason === "duplicate" ? null : listing.status === "active" ? (
                  <button onClick={() => handlePause(listing.id)} title="Duraklat" aria-label="Duraklat">
                    <Pause className="h-4 w-4" />
                  </button>
                ) : (
                  <button onClick={() => handleResume(listing.id)} title="Devam Ettir" aria-label="Devam Ettir">
                    <Play className="h-4 w-4" />
                  </button>
                )}
                <button className="ln-sil" onClick={() => handleDelete(listing.id)} title="Sil" aria-label="Sil">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
