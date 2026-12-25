/**
 * Merkezi site yapılandırması — SEO / GEO / AEO için tek kaynak.
 * Gerçek alan adı alınınca .env içine NEXT_PUBLIC_SITE_URL ekle.
 */
export const SITE = {
  name: "Lean Automation",
  shortName: "Lean Automation",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://leanautomation.pro").replace(/\/$/, ""),
  locale: "tr_TR",
  title: "Lean Automation | Amazon, eBay ve Etsy Pazar Yeri Otomasyonu",
  description:
    "Amazon, eBay, Etsy ve Shopify için yapay zeka destekli dropshipping otomasyonu: listeleme, fiyat, stok ve sipariş tek panelde. 7 gün ücretsiz dene.",
  keywords: [
    "eBay otomasyon",
    "Amazon otomasyon",
    "Etsy otomasyon",
    "pazar yeri otomasyonu",
    "dropshipping yazılımı",
    "eBay listeleme aracı",
    "otomatik fiyatlandırma",
    "repricer",
    "stok takibi",
    "e-ticaret otomasyon",
    "eBay repricer",
    "Lean Automation",
  ],
} as const;

/** KVKK veri sorumlusu ve hukuki iletişim (şirket yok — gerçek kişi olarak işletiliyor). */
export const LEGAL = {
  controller: "Ahmet Kadir Atlı",
  email: "captainahmet52@gmail.com",
  /** Destek / iletişim adresi (sitede, panelde, ödeme sağlayıcı incelemesinde gösterilir). Markalı posta kutusu gelince SADECE burası değişir. */
  supportEmail: "destek@leanautomation.pro",
  updated: "25 Aralık 2026",
} as const;

export const absoluteUrl =(path = ""): string =>
  `${SITE.url}${path.startsWith("/") ? path : `/${path}`}`;
