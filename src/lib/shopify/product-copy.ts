// AI ÜRÜN METNİ — Shopify yüklemesinde AliExpress başlığı OLDUĞU GİBİ gitmez
// ("2024 New Hot Sale Portable Neck Fan USB ... Free Shipping"). Model temiz bir
// başlık, açıklama, madde madde özellikler, SEO başlığı/açıklaması ve etiket yazar.
//
// ORTAK DEPO EKONOMİSİ (product-media ile aynı desen): metin ÜRÜN BAŞINA BİR KEZ
// üretilip AmazonDepotProduct.aiCopy'ye yazılır; aynı ürünü yükleyen herkes hazır
// metni kullanır. ANTHROPIC_API_KEY yoksa / kredi bittiyse / üretim patlarsa
// kural tabanlı temizlenmiş başlığa düşülür — yükleme asla durmaz.
//
// GÜVENLİK: model çıktısı HTML'e kaçışlanarak girer (mağaza vitrininde XSS yok);
// ürün başlığında olmayan teknik özellik uydurmak, sağlık iddiası, garanti ve kargo
// süresi vaadi yasak (dropshipping'de kargo süresi tedarikçiye göre değişir).

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

// campaign-draft / ugc-script ile aynı model (sahibin maliyet-öncelikli kararı)
const MODEL = "claude-haiku-4-5";
const MAX_TOKENS = 1500;

export const TITLE_MAX = 80;
export const SEO_TITLE_MAX = 70;
export const SEO_DESCRIPTION_MAX = 160;
const MAX_TAGS = 10;
const TAG_MAX = 40;
const MAX_BULLETS = 6;

export function isProductCopyConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export interface ProductCopyInput {
  title: string;
  category: string | null;
}

// Ham model çıktısı: esnek (madde fazlası / kısa etiket normalizeCopy'de düzeltilir)
const RawCopySchema = z.object({
  title: z.string(),
  intro: z.string(),
  bullets: z.array(z.string()).max(12),
  details: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
  tags: z.array(z.string()).max(20),
  productType: z.string(),
});

type RawCopy = z.infer<typeof RawCopySchema>;

// Normalize edilmiş metin — depoya yazılan da depodan okunan da bundan geçer
// (yazılan her kopya okunurken de geçerli sayılır → boşuna yeniden üretim yok)
const CopySchema = z.object({
  title: z.string().min(5),
  intro: z.string().min(20),
  bullets: z.array(z.string().min(5)).min(3).max(MAX_BULLETS),
  details: z.string().min(20),
  seoTitle: z.string().min(5),
  seoDescription: z.string().min(20),
  tags: z.array(z.string().min(2)).max(MAX_TAGS),
  productType: z.string().min(2),
});

export type ProductCopy = z.infer<typeof CopySchema>;

/** Shopify'a giden hazır alanlar. */
export interface ShopifyCopyFields {
  title: string;
  descriptionHtml?: string;
  seo?: { title: string; description: string };
  tags?: string[];
  productType?: string;
}

// Tedarikçi başlıklarındaki satış gürültüsü (AI yokken de temizlenir).
// Tek kelimelik gürültü ("new", "hot", yıl) YALNIZ başlık başında silinir —
// ortada ürün/stil adının parçası olabilir ("Hot Wheels Style", "2000 mAh").
const LEADING_NOISE = /^(?:20[12]\d|new|newest|hot|latest|upgraded?|original|genuine)\b(?![.,]?\d)/i;
const SUPPLIER_NOISE = [
  /\b(hot sale|best sellers?|drop ?shipping|wholesale|free shipping)\b/gi,
  /\b(aliexpress|amazon|ebay|temu|shein)\b/gi,
];
const EDGE_SEPARATORS_START = /^[\s,;:\-–|/]+/;
const EDGE_SEPARATORS_END = /[\s,;:\-–|/]+$/;

/** Baştaki/sondaki ayraç artıklarını temizler ("- Neck Fan |" → "Neck Fan"). */
function trimSeparators(text: string): string {
  return text.replace(EDGE_SEPARATORS_START, "").replace(EDGE_SEPARATORS_END, "");
}

/** Metni kelime sınırında kısaltır (yarım kelime bırakmaz). */
export function truncateAtWord(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : clean.slice(0, max)).replace(EDGE_SEPARATORS_END, "");
}

/** AI olmadan: tedarikçi başlığını satış gürültüsünden arındırır. */
export function cleanSupplierTitle(raw: string): string {
  let t = raw;
  for (const re of SUPPLIER_NOISE) t = t.replace(re, " ");
  // Ayraçlar boşluğa — bitişik eğik çizgi korunur ("12/24V", "Black/White")
  t = t.replace(/\s*[|,;]+\s*|\s+\/\s+/g, " ").replace(/\s+/g, " ");
  t = trimSeparators(t);
  for (let prev = ""; prev !== t; ) {
    prev = t;
    t = trimSeparators(t.replace(LEADING_NOISE, ""));
  }
  // Tamamı büyük harf kelimeleri (USB, LED gibi kısaltmalar hariç) düzelt
  t = t.replace(/\b[A-Z]{5,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
  const result = trimSeparators(truncateAtWord(t, TITLE_MAX));
  return result.length >= 3 ? result : truncateAtWord(raw, TITLE_MAX);
}

// Pazaryeri/reklam politikasına takılan ya da tutulamayacak vaatler
const DURATION = String.raw`\d+(\s*-\s*\d+)?\s*(business\s+)?(days?|hours?|hrs?|weeks?)`;
export const RISKY_CLAIMS = new RegExp(
  [
    String.raw`\b(cures?|cured|FDA|clinically (proven|tested)|doctor[- ]recommended|medical[- ]grade)\b`,
    String.raw`\b(free|fast|express|same[- ]day|next[- ]day) (shipping|delivery)\b`,
    String.raw`\b(ships?|shipped|delivered|arrives?) (in|within) ${DURATION}\b`,
    String.raw`\bguarantee[sd]?\b|\bwarrant(y|ies)\b|\bmoney[- ]back\b`,
  ].join("|"),
  "i"
);

/** Riskli vaat varsa ilk bulunan ifadeyi döner. */
export function findRiskyClaim(copy: ProductCopy): string | null {
  const all = [copy.title, copy.intro, copy.details, copy.seoTitle, copy.seoDescription, ...copy.bullets].join("\n");
  return all.match(RISKY_CLAIMS)?.[0] ?? null;
}

/** Uzunlukları Shopify/SEO sınırlarına çeker, etiketleri tekilleştirir (saf). */
export function normalizeCopy(copy: RawCopy): ProductCopy {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of copy.tags) {
    const tag = truncateAtWord(raw.replace(/^#/, "").replace(/,/g, " "), TAG_MAX).toLowerCase();
    if (tag.length < 2 || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return {
    title: truncateAtWord(copy.title, TITLE_MAX),
    intro: copy.intro.trim(),
    bullets: copy.bullets
      .map((b) => b.replace(/^[\s•\-*✓✅]+/, "").trim())
      .filter((b) => b.length >= 5)
      .slice(0, MAX_BULLETS),
    details: copy.details.trim(),
    seoTitle: truncateAtWord(copy.seoTitle, SEO_TITLE_MAX),
    seoDescription: truncateAtWord(copy.seoDescription, SEO_DESCRIPTION_MAX),
    tags,
    productType: truncateAtWord(copy.productType, 60),
  };
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Ürün açıklaması HTML'i — model metni her yerde kaçışlanır. */
export function renderDescriptionHtml(copy: ProductCopy): string {
  const items = copy.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("");
  return `<p>${escapeHtml(copy.intro)}</p><ul>${items}</ul><p>${escapeHtml(copy.details)}</p>`;
}

/** Depodaki AI metninden (ya da yoksa temizlenmiş başlıktan) Shopify alanları. */
export function toShopifyFields(rawTitle: string, copy: ProductCopy | null): ShopifyCopyFields {
  if (!copy) return { title: cleanSupplierTitle(rawTitle) };
  return {
    title: copy.title,
    descriptionHtml: renderDescriptionHtml(copy),
    seo: { title: copy.seoTitle, description: copy.seoDescription },
    tags: copy.tags,
    productType: copy.productType,
  };
}

export function buildProductCopyPrompt(input: ProductCopyInput): string {
  return [
    "You write product pages for a US Shopify store (dropshipping).",
    "Below is the raw supplier title of a product. Write clean, persuasive US-English",
    "store copy for it.",
    "",
    "PRODUCT DATA:",
    `- Supplier title: ${input.title}`,
    `- Category: ${input.category ?? "unknown"}`,
    "",
    "RULES:",
    `- title: clear product name a shopper would search for, max ${TITLE_MAX} chars.`,
    "  No years, no 'new/hot sale', no brand names, no ALL CAPS, no emojis.",
    "- intro: 2-3 sentences. Lead with the problem it solves or the moment it improves,",
    "  then what it is. Warm and concrete, not hype.",
    `- bullets: 4-${MAX_BULLETS} benefit-first points ('Benefit — how/feature'). Short.`,
    "- details: 2-3 sentences on use cases and who it is for.",
    "- ONLY use facts present in the supplier title. Do NOT invent specs, sizes,",
    "  materials, battery life, certifications, reviews, ratings or sales numbers.",
    "  If a detail is unknown, describe the benefit in general terms instead.",
    "- NO health/medical claims, NO shipping-time or free-shipping promises,",
    "  NO guarantees/warranties, NO competitor or marketplace names.",
    `- seoTitle: max ${SEO_TITLE_MAX} chars. seoDescription: max ${SEO_DESCRIPTION_MAX} chars, includes the main keyword.`,
    "- tags: 5-10 lowercase search terms shoppers use (no #).",
    "- productType: short category name, e.g. 'Portable Fan'.",
    "",
    "Return ONLY raw JSON in this shape (no markdown, no commentary):",
    `{"title":"...","intro":"...","bullets":["...","...","...","..."],"details":"...",`,
    `"seoTitle":"...","seoDescription":"...","tags":["...","..."],"productType":"..."}`,
  ].join("\n");
}

/** Model yanıtından JSON gövdesini çıkarır (kod bloğu sarmalına dayanıklı). */
export function extractJson(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("Yanıtta JSON bulunamadı");
  return text.slice(start, end + 1);
}

/** Model yanıtını sınırlara çekip doğrular; riskli vaat varsa hata (yeniden denenir). */
export function parseProductCopy(text: string): ProductCopy {
  const copy = CopySchema.parse(normalizeCopy(RawCopySchema.parse(JSON.parse(extractJson(text)))));
  const risky = findRiskyClaim(copy);
  if (risky) throw new Error(`Riskli vaat içeriyor: "${risky}"`);
  return copy;
}

export async function generateProductCopy(input: ProductCopyInput): Promise<ProductCopy> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY tanımlı değil — ürün metni üretici yapılandırılmamış");

  // Yükleme job'ı takılı kalmasın: kısa süre sınırı, SDK'nın kendi yeniden denemesi 1
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  const prompt = buildProductCopyPrompt(input);

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await client.messages.create({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: prompt }],
      });
      const text = res.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      return parseProductCopy(text);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(
    `Ürün metni üretilemedi: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

/** Depoda saklı kopyayı okur; şema dışıysa null (yeniden üretilir). */
export function readStoredCopy(value: unknown): ProductCopy | null {
  const parsed = CopySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Depo ürününün Shopify metnini döner — yoksa üretir ve depoya yazar.
 * Üretilemezse hata fırlatmaz, temizlenmiş tedarikçi başlığı döner.
 */
export async function ensureProductCopy(
  depotProductId: string,
  log: (msg: string) => void = () => {}
): Promise<ShopifyCopyFields> {
  const product = await prisma.amazonDepotProduct.findUnique({
    where: { id: depotProductId },
    select: { aliId: true, title: true, category: true, aiCopy: true },
  });
  if (!product) throw new Error(`Depo ürünü bulunamadı: ${depotProductId}`);
  const rawTitle = product.title ?? `Product ${product.aliId}`;

  const cached = readStoredCopy(product.aiCopy);
  if (cached) return toShopifyFields(rawTitle, cached);
  if (!isProductCopyConfigured() || !product.title) return toShopifyFields(rawTitle, null);

  try {
    const copy = await generateProductCopy({ title: product.title, category: product.category });
    await prisma.amazonDepotProduct
      .update({ where: { id: depotProductId }, data: { aiCopy: copy } })
      .catch((err: unknown) => log(`AI metin depoya yazılamadı: ${err instanceof Error ? err.message : String(err)}`));
    return toShopifyFields(rawTitle, copy);
  } catch (err) {
    log(`AI metin üretilemedi, temizlenmiş başlıkla devam: ${err instanceof Error ? err.message : String(err)}`);
    return toShopifyFields(rawTitle, null);
  }
}
