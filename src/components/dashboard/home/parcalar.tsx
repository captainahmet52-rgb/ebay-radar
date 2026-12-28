"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Plus, Zap } from "lucide-react";
import { RecentOrders } from "@/components/dashboard/recent-orders";
import { OnboardingCard } from "@/components/dashboard/onboarding-card";
import { TelegramPromptCard } from "@/components/dashboard/telegram-prompt-card";
import { GenelBakis } from "./genel-bakis";
import { money, shortName, type DashboardHome, type Stats } from "./veri";
import "@/components/layout/panel-ev.css";

// recharts paketin en ağır parçası; sayfa açılışını bloklamasın
const ProfitChart = dynamic(() => import("@/components/dashboard/profit-chart").then((m) => m.ProfitChart), {
  ssr: false,
  loading: () => <div className="ln-card h-[320px] animate-pulse" aria-hidden="true" />,
});

/** Fotoğraf yoksa ahtapot işareti; dış adresli olduğu için next/image kullanılmaz. */
export function Foto({ src, alt = "", className }: { src: string | null; alt?: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src ?? "/brand/ahtapot-mark-256.png"} alt={alt} className={className} draggable={false} />;
}

export function Siparisler({ orders }: { orders: DashboardHome["pendingOrders"] }) {
  if (!orders.length) return <p className="ln-ev-bos">Hepsi tamam, bekleyen sipariş yok.</p>;
  return (
    <ul className="ln-ev-sip">
      {orders.map((o) => (
        <li key={o.id}>
          <span className="ln-ev-f"><Foto src={o.image} /></span>
          <span className="ln-ev-ad">
            <b title={o.title}>{shortName(o.title)}</b>
            <small>{o.netProfit == null ? (o.soldPrice == null ? "Bekliyor" : `${money(o.soldPrice, o.currency)} satış`) : `${money(o.netProfit, o.currency)} kalıyor`}</small>
          </span>
          <Link href="/dashboard/orders" aria-label={`${shortName(o.title)} siparişine git`}>Siparişe git</Link>
        </li>
      ))}
    </ul>
  );
}

/** Üç tasarımın ortak alt bölümü: rehber, özet sayılar, grafik, son siparişler. */
export function AltBolum({ stats }: { stats: Stats }) {
  const ozet = [
    { label: "Toplam kâr", value: money(stats.totalProfit) },
    { label: "Başarı oranı", value: `%${stats.successRate.toLocaleString("tr-TR")}` },
    { label: "Ort. kâr/sipariş", value: money(stats.avgProfitPerOrder) },
    { label: "Toplam sipariş", value: stats.totalOrders.toLocaleString("tr-TR") },
    { label: "Aktif ilan", value: stats.activeListings.toLocaleString("tr-TR") },
  ];
  return (
    <div className="ln-ev-alt">
      <OnboardingCard status={stats.onboarding} />
      <TelegramPromptCard hasEbayAccount={stats.onboarding.hasEbayAccount} />
      {stats.onboarding.hasEbayAccount && <GenelBakis />}
      <dl className="ln-ev-ozet ln-card">
        {ozet.map((o) => (
          <div key={o.label}><dt>{o.label}</dt><dd>{o.value}</dd></div>
        ))}
      </dl>
      <div className="ln-ev-hizli">
        <Link href="/dashboard/products" className="ln-btn ln-btn-fill"><Plus className="h-4 w-4" aria-hidden="true" />Ürün Ekle</Link>
        <Link href="/dashboard/stores" className="ln-btn ln-btn-line"><Zap className="h-4 w-4" aria-hidden="true" />eBay Bağla</Link>
      </div>
      <div className="ln-grid ln-g-main">
        <ProfitChart data={stats.dailyProfit} />
        <RecentOrders orders={stats.recentOrders} />
      </div>
    </div>
  );
}

export function Durum({ tur, onRetry }: { tur: "yukleniyor" | "hata"; onRetry?: () => void }) {
  return (
    <div className={`ln-ev-durum ln-ev-${tur}`} role={tur === "hata" ? "alert" : "status"}>
      <Foto src={tur === "hata" ? "/brand/ahtapot-dusunuyor.webp" : "/brand/ahtapot-laptop.webp"} />
      <h1>{tur === "hata" ? "Panel yüklenemedi" : "Panel yükleniyor"}</h1>
      {tur === "hata" && (
        <>
          <p>Bağlantını kontrol edip yeniden dene.</p>
          <button type="button" className="ln-btn ln-btn-gold" onClick={onRetry}>Tekrar dene</button>
        </>
      )}
    </div>
  );
}

export function YeniMusteri({ stats, greeting }: { stats: Stats; greeting: string }) {
  return (
    <div className="ln-ev-alt">
      <div className="ln-ev-durum ln-ev-yeni">
        <Foto src="/brand/ahtapot-gosteriyor.webp" />
        <h1>{greeting} kaptan, hoş geldin</h1>
        <p>Mağazanı bağla, ilk ürününü ekle. Kârın ve siparişlerin burada görünecek.</p>
        <div className="ln-ev-hizli">
          <Link href="/dashboard/stores" className="ln-btn ln-btn-gold">eBay mağazanı bağla</Link>
          <Link href="/dashboard/products" className="ln-btn ln-btn-line">Ürün ekle</Link>
        </div>
      </div>
      <OnboardingCard status={stats.onboarding} />
      <TelegramPromptCard hasEbayAccount={stats.onboarding.hasEbayAccount} />
    </div>
  );
}
