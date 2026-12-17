/** Her fiziksel katalog ürünü için ayrı üretim ve SEO yönlendirmesi. */
import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";
export const ETSY_PRODUCT_PROMPTS: Record<string, Record<string, { subject: string; detail: string; seo: string }>> = {
  "Punch Needle": {
    "Tek Taraflı Anahtarlık": { subject: "flat single-sided punch needle keychain", detail: "one embroidered face, a neat finished back and a secure metal key ring; visible dense yarn loops", seo: "punch needle keychain, embroidered keyring" },
    "Yastık kılıfı": { subject: "punch needle decorative pillow cover", detail: "flat textile cover with a clearly finished opening and no pillow insert; tactile looped motif on the front", seo: "punch needle pillow cover, textured cushion" },
    "Bardak altlığı": { subject: "flat punch needle coaster", detail: "a stable, practical tabletop coaster with a finished edge, dense low-profile yarn loops and no bulky raised parts", seo: "punch needle coaster, textile coaster" },
    "Broş": { subject: "cohesive set of four flat punch needle brooches", detail: "four distinct 2D embroidered motifs, each with neat edges and a pin back; never stuffed toys", seo: "punch needle brooches, embroidered pins" },
    "Mousepad": { subject: "flat punch needle mouse pad", detail: "a smooth usable mouse area, stable backing, finished edges and restrained yarn texture away from the tracking surface", seo: "punch needle mouse pad, desk accessory" },
  },
  Crochet: {
    "Anahtarlık": { subject: "small crochet keychain", detail: "one compact crocheted motif with visible stitches and a securely attached key ring", seo: "crochet keychain, handmade keyring" },
    Amigurumi: { subject: "crochet amigurumi figure", detail: "one small three-dimensional soft figure with consistent stitches, simple sewn features and balanced proportions", seo: "amigurumi figure, crochet toy" },
    "Dönence": { subject: "crochet nursery mobile", detail: "several lightweight crochet shapes suspended from a balanced frame, shown safely away from a baby's reach", seo: "crochet nursery mobile, baby room decor" },
  },
  "3D": ETSY_3D_PRODUCT_PROMPTS,
  Tshirt: {
    "POD tasarımları": { subject: "original graphic t-shirt design", detail: "one original printable graphic on a plain shirt, shown without brand marks or copyrighted characters", seo: "graphic t shirt, original wearable art" },
  },
  "Cam Saat": {
    "Farklı temalı iç tasarımlar": { subject: "decorative glass wall clock", detail: "round wall clock with clear readable hands and hour markers, realistic glass face and one coherent interior theme", seo: "glass wall clock, home wall decor" },
  },
  "Metal Wall Art": {
    "Metal Pano": { subject: "laser-cut metal wall art panel", detail: "one flat, physically cuttable metal silhouette with connected shapes, clean edges and plausible mounting points", seo: "metal wall art, laser cut wall decor" },
  },
};

export function etsyProductPrompt(category: string, subCategory: string) {
  const prompt = ETSY_PRODUCT_PROMPTS[category]?.[subCategory];
  if (!prompt) throw new Error(`Etsy ürün promptu eksik: ${category} / ${subCategory}`);
  return prompt;
}
