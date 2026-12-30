"use client";

import Link from "next/link";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { storeName } from "@/lib/store-name";
import { storeAccessState } from "@/lib/store-access";
import { asStoreTier, STORE_TIER_LABEL_TR } from "@/lib/ebay/store-subscription";
import type { ShipFromInfo } from "@/app/dashboard/stores/ship-from-section";
import { money } from "./veri";
import { Depo } from "./genel-bakis-depo";
import { Hata } from "./genel-bakis-gruplar";

interface Magaza {
  id: string;
  ebayUserId: string;
  ebayUsername?: string | null;
  marketplace: string;
  needsReauth: boolean;
  trialEndsAt: string | null;
  paidUntil: string | null;
  activeListings: number;
  ebayStoreTier: string | null;
  ebayFreeListings: number | null;
  sellingLimitQtyLeft: number | null;
  sellingLimitAmountLeft: number | null;
  sellingLimitCurrency: string | null;
  adsEnabled: boolean;
  adRatePct: number;
  ads: { adCount: number | null; eligible: number };
  dailyUploadLimit: number | null;
  recommendedDailyUpload: number | null;
  shipFrom: ShipFromInfo;
  policies: { fulfillment: boolean; payment: boolean; returns: boolean; location: boolean };
}

const PAZAR: Record<string, string> = { EBAY_US: "ABD", EBAY_GB: "İngiltere", EBAY_DE: "Almanya", EBAY_AU: "Avustralya" };
const sayi = (n: number) => n.toLocaleString("tr-TR");

function durum(a: Magaza): { metin: string; renk: string } {
  if (a.needsReauth) return { metin: "Bağlantı koptu", renk: "ln-z4" };
  const s = storeAccessState({
    trialEndsAt: a.trialEndsAt ? new Date(a.trialEndsAt) : null,
    paidUntil: a.paidUntil ? new Date(a.paidUntil) : null,
  });
  if (s === "frozen") return { metin: "Donduruldu", renk: "ln-z4" };
  return s === "trial" ? { metin: "Deneme", renk: "ln-z5" } : { metin: "Aktif", renk: "ln-z1" };
}

function kalan(a: Magaza): string {
  const parca = [
    a.sellingLimitQtyLeft != null && `${sayi(a.sellingLimitQtyLeft)} adet`,
    a.sellingLimitAmountLeft != null && money(Math.round(a.sellingLimitAmountLeft), a.sellingLimitCurrency ?? "USD").replace(",00", ""),
  ].filter(Boolean);
  return parca.join(", ") || "—";
}

function gercekler(a: Magaza): [string, string][] {
  const paket = asStoreTier(a.ebayStoreTier);
  const p = a.policies;
  return [
    ["Yayındaki ilan", sayi(a.activeListings)],
    ["eBay paketi", paket ? `${STORE_TIER_LABEL_TR[paket]}${a.ebayFreeListings != null ? `, ${sayi(a.ebayFreeListings)} ücretsiz ilan` : ""}` : "—"],
    ["Kalan limit", kalan(a)],
    ["Reklam", a.adsEnabled ? `Açık, %${sayi(a.adRatePct)}${a.ads.adCount != null ? `, ${sayi(a.ads.adCount)} / ${sayi(a.ads.eligible)} ilanda` : ""}` : "Kapalı"],
    ["Günlük yükleme", String(a.dailyUploadLimit ?? a.recommendedDailyUpload ?? "—")],
    ["Politikalar", p.fulfillment && p.payment && p.returns && p.location ? "Hazır" : "Eksik"],
  ];
}

function Kart({ a, onChanged }: { a: Magaza; onChanged: () => void }) {
  const d = durum(a);
  return (
    <li className="ln-card ln-gb-magaza">
      <div className={`ln-dkimlik ${d.renk}`}>
        <span className="ln-avatar" aria-hidden="true">{storeName(a).slice(0, 1)}</span>
        <div className="ln-dkimlik-ad">
          <p>{storeName(a)}</p>
          <p className="text-sm font-semibold">{PAZAR[a.marketplace] ?? a.marketplace}</p>
        </div>
        <span className={`ln-durum${a.needsReauth ? " ln-gb-kopuk" : ""}`}>{d.metin}</span>
      </div>
      <Depo id={a.id} marketplace={a.marketplace} info={a.shipFrom} usReady={a.policies.location} onChanged={onChanged} />
      <dl className="ln-gercekler">
        {gercekler(a).map(([ad, deger]) => (
          <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>
        ))}
      </dl>
    </li>
  );
}

export function Magazalar() {
  const { data, error, mutate } = useSWR<{ data: Magaza[] }>("/api/ebay/accounts", fetcher);
  return (
    <div className="ln-gb-magazalar">
      <div className="ln-gb-bas">
        <h3>Mağazaların</h3>
        <Link href="/dashboard/stores" className="ln-btn ln-btn-line">Mağaza ayarlarını aç</Link>
      </div>
      {data ? (
        <ul>{data.data.map((a) => <Kart key={a.id} a={a} onChanged={() => mutate()} />)}</ul>
      ) : error ? (
        <Hata metin="Mağazaların yüklenemedi." onRetry={() => mutate()} />
      ) : (
        <div className="ln-gb-iskelet ln-gb-iskelet-magaza animate-pulse" role="status" aria-label="Mağazalar yükleniyor" />
      )}
    </div>
  );
}
