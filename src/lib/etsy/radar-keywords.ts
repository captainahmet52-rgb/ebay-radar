import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";

const SPECIAL: Record<string, string> = {
  "Tek Taraflı Anahtarlık": "Punch needle keychain", "Yastık kılıfı": "Punch needle pillow cover",
  "Bardak altlığı": "Punch needle coaster", "Broş": "Punch needle brooch", Mousepad: "Punch needle mouse pad",
  Anahtarlık: "Crochet keychain", Amigurumi: "Crochet amigurumi", "Dönence": "Crochet nursery mobile",
  "POD tasarımları": "Graphic t shirt", "Farklı temalı iç tasarımlar": "Glass wall clock",
  "Metal Pano": "Metal wall art",
};

function asciiWords(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i").replace(/İ/g, "I").replace(/[^A-Za-z ]/g, " ").replace(/\s+/g, " ").trim();
}

export function radarKeyword(category: string, subCategory: string): string | null {
  const catalog = ETSY_CATALOG.find((item) => item.name === category);
  if (!catalog || category === ETSY_CUSTOM_CATEGORY || category === "Digital" ||
      !catalog.subCategories.includes(subCategory)) return null;
  if (category === "3D") {
    const subject = ETSY_3D_PRODUCT_PROMPTS[subCategory as keyof typeof ETSY_3D_PRODUCT_PROMPTS]?.subject;
    const phrase = subject ? asciiWords(subject.replace(/^3D printed /i, "")) : asciiWords(subCategory);
    return `3D printed ${phrase}`.slice(0, 80);
  }
  return (SPECIAL[subCategory] ?? `${asciiWords(category)} ${asciiWords(subCategory)}`).slice(0, 80);
}
