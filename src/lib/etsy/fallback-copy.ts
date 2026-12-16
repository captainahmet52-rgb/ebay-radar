import { normalizeTags, type EtsyCopy } from "@/lib/etsy/photo-core";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";

type Concept = { subject: string; details: string; copy: EtsyCopy };

const PRODUCTS: Record<string, Record<string, string>> = {
  "Punch Needle": {
    "Tek Taraflı Anahtarlık": "punch needle keychain",
    "Yastık kılıfı": "punch needle pillow cover",
    "Bardak altlığı": "punch needle coaster",
    Broş: "punch needle brooch set",
    Mousepad: "punch needle mouse pad",
  },
  Crochet: {
    Anahtarlık: "crochet keychain",
    Amigurumi: "crochet amigurumi figure",
    Dönence: "crochet nursery mobile",
  },
  "3D": {
    Anahtarlık: "3d printed keychain",
    Figure: "3d printed figure",
    Kalemlik: "3d printed pencil holder",
    Saksı: "3d printed plant pot",
    "Diş fırçalığı": "3d printed toothbrush holder",
    "Telefon standı": "3d printed phone stand",
    "Masa organizeri": "3d printed desk organizer",
    "Mum tutucu": "3d printed candle holder",
    "Araba parfümü": "3d printed car diffuser holder",
  },
  Tshirt: { "POD tasarımları": "graphic t-shirt" },
  "Cam Saat": { "Farklı temalı iç tasarımlar": "glass wall clock" },
  "Metal Wall Art": { "Metal Pano": "metal wall art panel" },
};

const THEMES = [
  { name: "Botanical Garden", detail: "fern leaves and small wildflowers in sage green, ivory and terracotta", tag: "botanical style" },
  { name: "Coastal Lines", detail: "flowing wave shapes in sand, pale blue and deep navy", tag: "coastal style" },
  { name: "Autumn Meadow", detail: "soft leaf and flower motifs in rust, ochre and warm cream", tag: "autumn decor" },
  { name: "Midnight Stars", detail: "small stars and a crescent in midnight blue, cream and muted gold", tag: "celestial style" },
  { name: "Modern Shapes", detail: "rounded geometric forms in clay, blush and charcoal", tag: "modern design" },
] as const;

const VARIANTS = [
  { name: "Soft", detail: "soft edges and gentle contrast" },
  { name: "Bold", detail: "strong contrast and clearly defined shapes" },
  { name: "Minimal", detail: "simple shapes and generous negative space" },
  { name: "Playful", detail: "small asymmetrical details and lively spacing" },
  { name: "Classic", detail: "balanced proportions and a restrained palette" },
  { name: "Rustic", detail: "organic edges and a warm, natural finish" },
  { name: "Modern", detail: "clean lines and a contemporary composition" },
  { name: "Warm", detail: "warm tones and subtle tonal variation" },
  { name: "Calm", detail: "muted tones and an understated composition" },
  { name: "Vivid", detail: "saturated accents and crisp outlines" },
] as const;

const MATERIAL: Record<string, string> = {
  "Punch Needle": "dense, flat looped yarn embroidery",
  Crochet: "visible crochet stitches and soft yarn texture",
  "3D": "a clean layered 3D printed surface",
  Tshirt: "a crisp graphic print on a plain T-shirt",
  "Cam Saat": "a decorated center beneath glass with clear clock hands",
  "Metal Wall Art": "a clean laser-cut metal silhouette",
};

const CATEGORY_TAGS: Record<string, string[]> = {
  "Punch Needle": ["punch needle", "yarn embroidery", "textile gift", "fiber art"],
  Crochet: ["crochet gift", "yarn craft", "crochet decor", "soft toy gift"],
  "3D": ["3d printed", "desk accessory", "modern gift", "printed decor"],
  Tshirt: ["graphic tee", "wearable art", "printed shirt", "casual outfit"],
  "Cam Saat": ["glass wall clock", "wall clock", "interior accent", "clock decor"],
  "Metal Wall Art": ["metal wall art", "wall decor", "metal panel", "statement decor"],
};

function conceptFor(runId: string, product: string, previousTitles: string[]) {
  const seed = [...runId].reduce((total, char) => total + char.charCodeAt(0), 0);
  for (let offset = 0; offset < THEMES.length * VARIANTS.length; offset++) {
    const index = (seed + offset) % (THEMES.length * VARIANTS.length);
    const theme = THEMES[Math.floor(index / VARIANTS.length)];
    const variant = VARIANTS[index % VARIANTS.length];
    const prefix = `${theme.name} ${variant.name} ${product}`;
    if (!previousTitles.some((title) => title.startsWith(prefix))) return { theme, variant };
  }
  throw new Error("Katalogdaki benzersiz ürün konseptleri tükendi");
}

/** Deterministic catalog copy when the external text service is unavailable. */
export function fallbackEtsyConcept(category: string, subCategory: string, runId: string, previousTitles: string[] = []): Concept {
  const product = PRODUCTS[category]?.[subCategory];
  if (!product) throw new Error("Desteklenmeyen fiziksel Etsy kategorisi");
  const brooch = category === "Punch Needle" && subCategory === "Broş";
  const label = brooch ? "punch needle brooches" : product;
  const { theme, variant } = conceptFor(runId, label, previousTitles);
  const subject = `${theme.name} ${variant.name} ${label}`;
  const details = brooch
    ? `four distinct flat 2D brooch motifs inspired by ${theme.detail}, with ${variant.detail}; dense punch needle yarn loops; a cohesive four-piece set, not stuffed toys`
    : `one physically producible ${product} featuring ${theme.detail}, with ${variant.detail}; ${MATERIAL[category]}`;
  const title = `${subject} | ${brooch ? "Set of 4 Embroidered Pins" : "Made to Order Design"}`;
  const description = brooch
    ? `A four-piece punch needle brooch set inspired by ${theme.name.toLowerCase()}. Each flat motif follows the same ${theme.detail} color story, with ${variant.detail}. The group brings texture and color to jackets, bags or gift wrapping, with visible looped yarn details in every piece.`
    : `A ${product} inspired by ${theme.name.toLowerCase()}. The design features ${theme.detail}, ${variant.detail}, and ${MATERIAL[category]}. Its color palette gives this made-to-order piece a distinctive look for everyday use or gifting.`;
  const tags = normalizeTags([
    ...(brooch ? ["punch needle brooch", "embroidered pins"] : []),
    ...etsyProductPrompt(category, subCategory).seo.split(",").map((term) => term.trim()),
    product, ...CATEGORY_TAGS[category], theme.tag,
    "made to order", "gift idea", "unique design", "creative gift", "colorful gift",
    "artisan style", "small batch", "thoughtful gift", "birthday gift", "modern style",
    "decor gift", "personal gift", "design lover",
  ]);
  if (tags.length !== 13) throw new Error("Yedek Etsy etiketleri oluşturulamadı");
  return { subject, details, copy: { title, description, tags } };
}
