/** Etsy üretim kataloğu — kategori → ürün türü listesi. */

import { ETSY_3D_PRODUCTS } from "@/lib/etsy/3d-products";

export interface EtsyCatalogCategory {
  name: string;
  icon: string;
  description: string;
  subCategories: readonly string[];
}

/** A store can rotate through every approved product type in a category. */
export const ETSY_MIXED_SUBCATEGORY = "__MIXED__";
export const ETSY_MIXED_LABEL = "Karışık ürün yükle";
/** User-owned products are uploaded as photos; they do not use catalog pricing or cron production. */
export const ETSY_CUSTOM_CATEGORY = "Kendi Ürünlerim";
export const ETSY_CUSTOM_SUBCATEGORY = "Tek fotoğraftan varyant";

export const ETSY_CATALOG: readonly EtsyCatalogCategory[] = [
  {
    name: "Punch Needle",
    icon: "🪡",
    description: "El yapımı punch needle işleme ürünleri",
    subCategories: [
      "Tek Taraflı Anahtarlık",
      "Yastık kılıfı",
      "Bardak altlığı",
      "Broş",
      "Mousepad",
    ],
  },
  {
    name: "Crochet",
    icon: "🧶",
    description: "Tığ işi örgü ürünler",
    subCategories: ["Anahtarlık", "Amigurumi", "Dönence"],
  },
  {
    name: "3D",
    icon: "🖨️",
    description: "3D baskı dekoratif ve fonksiyonel ürünler",
    subCategories: ETSY_3D_PRODUCTS,
  },
  {
    name: "Tshirt",
    icon: "👕",
    description: "Print-on-demand tişört tasarımları",
    subCategories: ["POD tasarımları"],
  },
  {
    name: "Cam Saat",
    icon: "🕐",
    description: "İç mekan temalı cam duvar saatleri",
    subCategories: ["Farklı temalı iç tasarımlar"],
  },
  {
    name: "Digital",
    icon: "📁",
    description: "Dijital indirilebilir PDF pattern dosyaları",
    subCategories: [
      "Amigurumi Crochet Pattern PDF",
      "Knitted Clothing Pattern PDF",
      "Crochet Bag Pattern PDF",
    ],
  },
  {
    name: "Metal Wall Art",
    icon: "🖼️",
    description: "Metal kesim duvar dekorasyonu",
    subCategories: ["Metal Pano"],
  },
] as const;

export const ETSY_CURRENCIES = ["USD", "TRY"] as const;

/** Yeni mağazanın Atölye paketindeki üretim aralığı (saat). */
export const DEFAULT_INTERVAL_HOURS = 12;

export function findCatalogCategory(name: string): EtsyCatalogCategory | undefined {
  return ETSY_CATALOG.find((c) => c.name === name);
}

/** Kategori + alt kategori ikilisi katalogda birebir var mı? */
export function isValidCatalogPair(category: string, subCategory: string): boolean {
  if (category === ETSY_CUSTOM_CATEGORY) return subCategory === ETSY_CUSTOM_SUBCATEGORY;
  return subCategory === ETSY_MIXED_SUBCATEGORY
    ? category === "3D" && Boolean(findCatalogCategory(category)?.subCategories.length)
    : (findCatalogCategory(category)?.subCategories ?? []).includes(subCategory);
}
