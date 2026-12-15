/**
 * Pazar yeri açılış sayfaları (SEO) için içerik şeması.
 * İçerik saf veridir (JSX/className yok) → vitest ile doğrulanır, sayfalar yalnız render eder.
 */
export interface LandingFaqItem {
  q: string;
  a: string;
}

export interface LandingSubsection {
  heading: string;
  body: string;
}

export interface LandingSection {
  /** H2 */
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  /** H3 + kısa metin kartları */
  subsections?: LandingSubsection[];
}

export interface LandingToolLink {
  /** Mutlak yol, ör. "/ebay-kar-hesaplama" */
  path: string;
  label: string;
  /** Bağlantının altındaki tek cümlelik açıklama */
  description: string;
}

export type MarketplaceKey = "ebay" | "amazon" | "etsy" | "shopify";

export interface LandingPageContent {
  key: MarketplaceKey;
  /** Mutlak yol, ör. "/ebay-dropshipping-otomasyonu" */
  path: string;
  /** Üst menü / alt bilgi / "diğer pazar yerleri" bağlantı metni */
  navLabel: string;
  /** Marka rengi (kart vurguları için) */
  accent: string;
  /** <title> — marka dahil en fazla 60 karakter */
  metaTitle: string;
  /** meta description — en fazla 155 karakter */
  metaDescription: string;
  /** Sayfanın tek H1'i; anahtar kelimeyi içerir */
  h1: string;
  lead: string;
  /** Platformun gerçek durumunu dürüstçe belirten kısa not (varsa) */
  statusNote?: string;
  sections: LandingSection[];
  faq: LandingFaqItem[];
  /** İlgili blog yazılarının slug'ları */
  relatedPosts: string[];
  /** İlgili ücretsiz araç sayfası (varsa) */
  tool?: LandingToolLink;
}
