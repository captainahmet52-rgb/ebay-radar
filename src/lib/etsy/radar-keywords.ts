import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { CHINA_CATALOG } from "@/lib/etsy/china-catalog";
import { ETSY_PRODUCT_PROMPTS } from "@/lib/etsy/product-prompts";

function asciiWords(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i")
    .replace(/[^A-Za-z ]/g, " ")
    // Aramada sonucu daraltan adet/sıfat ifadeleri atılır ("cohesive set of four flat ... brooches").
    .replace(/\b(cohesive|flat|single sided|set of (two|four)|pair of|(three|four) piece)\b/gi, " ").replace(/\s+/g, " ").trim();
}

export function radarKeyword(category: string, subCategory: string): string | null {
  const china = CHINA_CATALOG.find((item) => item.name === category);
  if (china) return china.searches.find((item) => item.name === subCategory)?.query ?? null;
  const catalog = ETSY_CATALOG.find((item) => item.name === category);
  if (!catalog || category === ETSY_CUSTOM_CATEGORY || category === "Digital" || !catalog.subCategories.includes(subCategory)) return null;
  const subject = ETSY_PRODUCT_PROMPTS[category]?.[subCategory]?.subject;
  if (!subject) return null;
  if (category === "3D") return `3D printed ${asciiWords(subject.replace(/^3D printed /i, ""))}`.slice(0, 80);
  if (subCategory === "POD tasarımları") return "Graphic t shirt";
  const prefixes: Record<string, string> = { Crochet: "crochet", "Punch Needle": "punch needle", "Metal Wall Art": "metal", "Cam Kesim": "glass", Tufted: "tufted", Rattan: "rattan", Makrome: "macrame", "Gümüş Takı": "silver" };
  const phrase = asciiWords(subject);
  const prefix = prefixes[category];
  return (prefix && !phrase.toLowerCase().includes(prefix) ? `${prefix} ${phrase}` : phrase).slice(0, 80);
}
