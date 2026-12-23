import { normalizeTags, type EtsyCopy } from "@/lib/etsy/photo-core";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";
import { ETSY_PRODUCT_PROMPTS } from "@/lib/etsy/product-prompts";
import { ETSY_SIMPLE_MANUFACTURING_GUIDANCE } from "@/lib/etsy/manufacturing-guidance";

type Concept = { subject: string; details: string; copy: EtsyCopy };

const PRODUCTS: Record<string, Record<string, string>> = Object.fromEntries(
  Object.entries(ETSY_PRODUCT_PROMPTS).map(([category, prompts]) => [
    category,
    Object.fromEntries(Object.entries(prompts).map(([subCategory, prompt]) => [subCategory, prompt.subject])),
  ]),
);

const THEMES = [
  { name: "Botanical Garden", detail: "a simple bold leaf emblem with broad smooth curves and one large central shape in sage green, ivory and terracotta", tag: "botanical style" },
  { name: "Coastal Lines", detail: "a simple rounded pebble silhouette with one broad wave groove in sand, pale blue and deep navy", tag: "coastal style" },
  { name: "Autumn Meadow", detail: "a simple arched leaf outline with one broad stem detail in rust, ochre and warm cream", tag: "autumn decor" },
  { name: "Midnight Stars", detail: "a clean crescent or single star emblem with open negative space in midnight blue, cream and muted gold", tag: "celestial style" },
  { name: "Modern Shapes", detail: "two or three large rounded geometric blocks with clean edges in clay, blush and charcoal", tag: "modern design" },
] as const;

const VARIANTS = [
  { name: "Soft", detail: "soft edges and gentle contrast" },
  { name: "Bold", detail: "strong contrast and clearly defined shapes" },
  { name: "Minimal", detail: "simple shapes and generous negative space" },
  { name: "Playful", detail: "one bold rounded accent and generous spacing" },
  { name: "Classic", detail: "balanced proportions and a restrained palette" },
  { name: "Rustic", detail: "organic edges and a warm, natural finish" },
  { name: "Modern", detail: "clean lines and a contemporary composition" },
  { name: "Warm", detail: "warm tones and subtle tonal variation" },
  { name: "Calm", detail: "muted tones and an understated composition" },
  { name: "Vivid", detail: "saturated accents and crisp outlines" },
] as const;

type StructuralForm = { name: string; detail: string };

const ANIMAL_FORMS: StructuralForm[] = [
  { name: "Seated Cat", detail: "one compact seated cat body with broad upright ears and two simple paws" },
  { name: "Standing Dog", detail: "one sturdy standing dog body with four short block-like legs and one thick curved tail" },
  { name: "Lying Bear", detail: "one low single-piece bear body with broad paws and a calm horizontal posture" },
  { name: "Curling Fox", detail: "one rounded fox body with a single thick tail curve wrapping around it" },
  { name: "Simple Puppy", detail: "one compact puppy body with a broad head, short legs and one rounded tail" },
  { name: "Sleeping Bunny", detail: "one rounded sleeping bunny body with two thick folded ears" },
  { name: "Perched Owl", detail: "one compact owl body with two broad wings and a simple face" },
  { name: "Trotting Deer", detail: "one simple deer body with a broad neck and four sturdy legs" },
  { name: "Pouncing Cat", detail: "one simple cat body with a broad front and raised rear, without thin limbs" },
  { name: "Rounded Hedgehog", detail: "one rounded hedgehog body with a smooth back and a simple face" },
  { name: "Howling Wolf", detail: "one sturdy wolf body with a broad muzzle and four simple legs" },
  { name: "Simple Bird", detail: "one rounded bird body with two broad wings and no thin feathers" },
];

const GENERIC_FORMS: StructuralForm[] = [
  { name: "Arch Profile", detail: "an arched profile with a clear functional opening" },
  { name: "Rounded Block", detail: "a single rounded block profile with stable functional geometry" },
  { name: "Single Groove", detail: "a smooth profile with one broad functional groove" },
  { name: "Broad Leaf", detail: "a broad leaf-inspired profile with smooth edges and no fine cutouts" },
  { name: "Soft Wave", detail: "a simple flowing wave profile with one practical opening" },
  { name: "Simple Loop", detail: "a clean rounded loop profile with a sturdy functional core" },
  { name: "Two Tier", detail: "two large stable geometric levels with no fragile edges" },
  { name: "Oval Frame", detail: "a smooth oval frame with a clear center opening" },
  { name: "Rounded Stack", detail: "two or three broad rounded sections with stable contact points" },
  { name: "Bold Cutout", detail: "one large clean cutout with thick surrounding walls" },
  { name: "Faceted Block", detail: "a small number of broad facets on a sturdy block form" },
  { name: "Simple Spiral", detail: "one broad continuous spiral with a stable base" },
];

const FLAT_FORMS: StructuralForm[] = [
  { name: "Round Medallion", detail: "a flat round medallion with a bold central motif" },
  { name: "Arched Badge", detail: "a flat arched badge with a strong outer contour" },
  { name: "Single Stripe", detail: "a flat design with one broad stripe and a clean outer contour" },
  { name: "Broad Leaf Patch", detail: "a flat broad leaf patch with a smooth edge and no fine cutouts" },
  { name: "Simple Wave", detail: "a flat simple wave composition with a sweeping outer contour" },
  { name: "Asymmetric Patch", detail: "a flat asymmetric patch with an intentionally irregular edge" },
];

function structuralForms(category: string, subCategory: string): StructuralForm[] {
  const text = `${category} ${subCategory}`;
  const animalProduct = /anahtarlık|figür|amigurumi|oyuncak|kukla|hayvan|büst/i.test(text);
  if (["Punch Needle", "Tshirt", "Tufted", "Cam Kesim", "Metal Wall Art"].includes(category)) return FLAT_FORMS;
  return animalProduct ? ANIMAL_FORMS : GENERIC_FORMS;
}

const MATERIAL: Record<string, string> = {
  "Punch Needle": "dense, flat looped yarn embroidery",
  Crochet: "visible crochet stitches and soft yarn texture",
  "3D": "a clean smooth 3D printed surface",
  Tshirt: "a crisp graphic print on a plain T-shirt",
  "Cam Kesim": "printed tempered glass with polished edges",
  "Metal Wall Art": "a clean laser-cut metal silhouette",
  Tufted: "durable tufted yarn with a firm backing",
  Rattan: "firm handwoven natural rattan",
  Makrome: "durable knotted cotton cord",
  "Ahşap ve Mermer": "sealed solid wood and polished marble",
  "Gümüş Takı": "polished 925 sterling silver",
};

const CATEGORY_TAGS: Record<string, string[]> = {
  "Punch Needle": ["punch needle", "yarn embroidery", "textile gift", "fiber art"],
  Crochet: ["crochet gift", "yarn craft", "crochet decor", "soft toy gift"],
  "3D": ["3d printed", "desk accessory", "modern gift", "printed decor"],
  Tshirt: ["graphic tee", "wearable art", "printed shirt", "casual outfit"],
  "Cam Kesim": ["printed glass", "tempered glass", "glass home decor", "glass gift"],
  "Metal Wall Art": ["metal decor", "steel home decor", "laser cut metal", "metal gift"],
  Tufted: ["tufted decor", "yarn textile", "tufted gift", "textile gift"],
  Rattan: ["rattan decor", "woven decor", "rattan home", "woven gift"],
  Makrome: ["macrame decor", "cotton knotwork", "macrame gift", "woven accessory"],
  "Ahşap ve Mermer": ["natural home decor", "artisan furniture", "natural materials", "home storage"],
  "Gümüş Takı": ["silver necklace", "sterling silver", "silver jewelry", "silver pendant"],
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
  return { subject, details: `${details} ${ETSY_SIMPLE_MANUFACTURING_GUIDANCE}`, copy: { title, description, tags } };
}
