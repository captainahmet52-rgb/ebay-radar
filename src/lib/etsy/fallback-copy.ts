import { normalizeTags, type EtsyCopy } from "@/lib/etsy/photo-core";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";
import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";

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
  "3D": Object.fromEntries(Object.entries(ETSY_3D_PRODUCT_PROMPTS).map(([name, prompt]) => [name, prompt.subject])),
  Tshirt: { "POD tasarımları": "graphic t-shirt" },
  "Cam Saat": { "Farklı temalı iç tasarımlar": "glass wall clock" },
  "Metal Wall Art": { "Metal Pano": "metal wall art panel" },
};

const THEMES = [
  { name: "Botanical Garden", detail: "an original leaf-medallion silhouette with layered fern relief and small floral cutouts in sage green, ivory and terracotta", tag: "botanical style" },
  { name: "Coastal Lines", detail: "an original rounded pebble silhouette with interlocking wave relief in sand, pale blue and deep navy", tag: "coastal style" },
  { name: "Autumn Meadow", detail: "an original arched-leaf silhouette with raised meadow motifs in rust, ochre and warm cream", tag: "autumn decor" },
  { name: "Midnight Stars", detail: "an original crescent-and-star silhouette with layered celestial relief in midnight blue, cream and muted gold", tag: "celestial style" },
  { name: "Modern Shapes", detail: "an original stacked geometric silhouette with offset circles and clean facets in clay, blush and charcoal", tag: "modern design" },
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

type StructuralForm = { name: string; detail: string };

const ANIMAL_FORMS: StructuralForm[] = [
  { name: "Seated Cat", detail: "a clearly seated cat silhouette with upright ears and compact paws" },
  { name: "Standing Dog", detail: "a clearly standing dog silhouette with four visible legs and an upright tail" },
  { name: "Lying Bear", detail: "a low lying bear silhouette with a horizontal body and relaxed paws" },
  { name: "Curling Fox", detail: "a curled fox silhouette with a large tail wrapping around the body" },
  { name: "Playful Puppy", detail: "a playful puppy silhouette with a lowered front and raised rear" },
  { name: "Sleeping Bunny", detail: "a compact sleeping bunny silhouette with folded ears and a rounded body" },
  { name: "Perched Owl", detail: "a perched owl silhouette with a compact body and clearly separated wing shapes" },
  { name: "Trotting Deer", detail: "a trotting deer silhouette with an elongated neck and clearly separated legs" },
  { name: "Pouncing Cat", detail: "a pouncing cat silhouette with an extended front and raised hindquarters" },
  { name: "Rolling Hedgehog", detail: "a rounded hedgehog silhouette with a readable curled posture and textured back" },
  { name: "Howling Wolf", detail: "a howling wolf silhouette with an upturned muzzle and a stable four-legged stance" },
  { name: "Flying Bird", detail: "a compact bird silhouette with spread wings and a clear central body" },
];

const GENERIC_FORMS: StructuralForm[] = [
  { name: "Arch Profile", detail: "an arched profile with a clear functional opening" },
  { name: "Tiered Geometric", detail: "a stepped geometric profile with distinct functional levels" },
  { name: "Leaf Relief", detail: "a leaf-inspired profile with layered relief while preserving usability" },
  { name: "Wave Cutout", detail: "a flowing wave profile with a practical cutout or opening" },
  { name: "Modular Rounded", detail: "a rounded modular profile assembled from clearly readable sections" },
  { name: "Asymmetric Facets", detail: "an asymmetric faceted profile with stable functional geometry" },
  { name: "Orbit Loop", detail: "an interlocking orbital profile with a clearly readable functional core" },
  { name: "Stacked Pebbles", detail: "a stacked pebble profile with stable contact points and soft transitions" },
  { name: "Braided Ridge", detail: "a continuous braided ridge profile that remains easy to use" },
  { name: "Petal Frame", detail: "a petal-like frame with a clear center opening or usable surface" },
  { name: "Folded Ribbon", detail: "a folded ribbon profile with a continuous printable path" },
  { name: "Spiral Bloom", detail: "a controlled spiral bloom profile with a stable base and readable layers" },
];

const FLAT_FORMS: StructuralForm[] = [
  { name: "Round Medallion", detail: "a flat round medallion with a bold central motif" },
  { name: "Arched Badge", detail: "a flat arched badge with a strong outer contour" },
  { name: "Layered Relief", detail: "a flat layered relief with clearly separated stitched planes" },
  { name: "Botanical Cutout", detail: "a flat botanical cutout with a readable negative-space edge" },
  { name: "Abstract Wave", detail: "a flat abstract wave composition with a sweeping outer contour" },
  { name: "Asymmetric Patch", detail: "a flat asymmetric patch with an intentionally irregular edge" },
];

function structuralForms(category: string, subCategory: string): StructuralForm[] {
  const text = `${category} ${subCategory}`;
  const animalProduct = /anahtarlık|figür|amigurumi|oyuncak|kukla|hayvan|büst/i.test(text);
  if (category === "Punch Needle" || category === "Tshirt") return FLAT_FORMS;
  return animalProduct ? ANIMAL_FORMS : GENERIC_FORMS;
}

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

function conceptFor(runId: string, category: string, subCategory: string, product: string, previousTitles: string[]) {
  const seed = [...runId].reduce((total, char) => total + char.charCodeAt(0), 0);
  const forms = structuralForms(category, subCategory);
  for (let offset = 0; offset < THEMES.length * VARIANTS.length; offset++) {
    const index = (seed + offset) % (THEMES.length * VARIANTS.length);
    const theme = THEMES[Math.floor(index / VARIANTS.length)];
    const variant = VARIANTS[index % VARIANTS.length];
    const form = forms[index % forms.length];
    const prefix = `${theme.name} ${variant.name} ${form.name} ${product}`;
    if (!previousTitles.some((title) => title.startsWith(prefix))) return { theme, variant, form };
  }
  throw new Error("Katalogdaki benzersiz ürün konseptleri tükendi");
}

/** Deterministic catalog copy when the external text service is unavailable. */
export function fallbackEtsyConcept(category: string, subCategory: string, runId: string, previousTitles: string[] = []): Concept {
  const product = PRODUCTS[category]?.[subCategory];
  if (!product) throw new Error("Desteklenmeyen fiziksel Etsy kategorisi");
  const brooch = category === "Punch Needle" && subCategory === "Broş";
  const label = brooch ? "punch needle brooches" : product;
  const { theme, variant, form } = conceptFor(runId, category, subCategory, label, previousTitles);
  const subject = `${theme.name} ${variant.name} ${form.name} ${label}`;
  const formDetail = `${form.detail}; adapt this form to the product's required function and attachment points`;
  const details = brooch
    ? `four distinct flat 2D brooch motifs inspired by ${theme.detail}, with ${variant.detail}; ${formDetail}; dense punch needle yarn loops; a cohesive four-piece set, not stuffed toys`
    : category === "3D"
    ? `${etsyProductPrompt(category, subCategory).detail} Design form: ${formDetail}. Design theme: ${theme.detail}; ${variant.detail}; ${MATERIAL[category]}`
    : `one physically producible ${product} featuring ${formDetail}; ${theme.detail}, with ${variant.detail}; ${MATERIAL[category]}`;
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
