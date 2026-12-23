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
    name: "3D",
    icon: "🖨️",
    description: "3D baskı dekoratif ve fonksiyonel ürünler",
    subCategories: ETSY_3D_PRODUCTS,
  },
  {
    name: "Crochet",
    icon: "🧶",
    description: "Tığ işi örgü ürünler",
    subCategories: [
      "Anahtarlık",
      "Amigurumi",
      "Dönence",
      "4'lü bardak altlığı",
      "Araba aksesuarı",
      "Koltuk aksesuarı",
      "Mendil kutusu kılıfı",
      "Termos kılıfı",
      "Amigurumi havluluk",
      "Amigurumi poşetlik",
      "Araç organizatörü",
      "Telefon askısı",
      "Noel çorabı",
      "Parmaksız eldiven",
      "Çıt çıt toka (çift)",
      "Çiçekli kitap ayracı",
      "Amigurumi isim girlandı",
      "İsimli kapı çelengi",
      "Amigurumi perde tutacağı",
    ],
  },
  {
    name: "Punch Needle",
    icon: "🪡",
    description: "El yapımı punch needle işleme ürünleri",
    subCategories: [
      "Tek Taraflı Anahtarlık",
      "Yastık kılıfı",
      "4'lü bardak altlığı",
      "Broş",
      "2'li mousepad seti",
      "3 parça kitap ayracı",
      "Tablo",
      "Kapı süsü",
      "Ayna",
      "Köpek tasması",
      "Yılbaşı ağacı süsü",
      "Valiz kılıfı",
      "Bebek mama önlüğü",
    ],
  },
  {
    name: "Metal Wall Art",
    icon: "🖼️",
    description: "Metal kesim dekoratif ve işlevsel ürünler",
    subCategories: [
      "Metal Pano",
      "Metal masa saati",
      "Metal duvar saati",
      "Metal anahtar askısı",
      "Metal peçetelik",
      "Metal nihale",
      "Metal bahçe süsü",
      "Metal telefon standı",
      "Metal masa biblosu",
    ],
  },
  {
    name: "Cam Kesim",
    icon: "🔷",
    description: "Baskılı temperli cam ürünler",
    subCategories: ["Kesme tahtası", "Cam saat", "Cam tablo"],
  },
  {
    name: "Tufted",
    icon: "🧵",
    description: "Tufted tekstil ürünleri",
    subCategories: ["Tufted yastık", "Tufted mousepad seti", "Tufted yer halısı", "Tufted ayna"],
  },
  {
    name: "Rattan",
    icon: "🧺",
    description: "El örgüsü rattan dekor ve ev ürünleri",
    subCategories: [
      "Dekoratif piknik sepeti",
      "Büyük rattan ayna",
      "Rattan ayna",
      "Rattan kapı süsü",
      "Rattan lamba",
      "Asılı saksılık",
      "Rattan yatak başlığı",
      "Sunum tepsisi",
      "Çok amaçlı sepet",
      "Şeker sepeti",
      "Saçaklı tavan lambası",
      "Ayıcık tavan lambası",
    ],
  },
  {
    name: "Makrome",
    icon: "🪢",
    description: "El düğümü makrome ürünleri",
    subCategories: ["Makrome anahtarlık"],
  },
  {
    name: "Ahşap ve Mermer",
    icon: "🪵",
    description: "Ahşap ve mermer ev ürünleri",
    subCategories: ["Mermer lavabo dolabı", "Ahşap duvar rafı", "El boyama ahşap duvar rafı"],
  },
  {
    name: "Gümüş Takı",
    icon: "💍",
    description: "El yapımı gümüş takı",
    subCategories: ["Gümüş kolye"],
  },
  {
    name: "Tshirt",
    icon: "👕",
    description: "Print-on-demand tişört tasarımları",
    subCategories: ["POD tasarımları"],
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
    ? category !== "Digital" && Boolean(findCatalogCategory(category)?.subCategories.length)
    : (findCatalogCategory(category)?.subCategories ?? []).includes(subCategory);
}
