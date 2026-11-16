// MAĞAZA KURULUMU — bağlanan Shopify mağazasına iade/kargo/iletişim politikaları ve
// Hakkımızda / SSS / İletişim sayfaları. Politikalar ŞABLONDAN üretilir (hukuki metinde
// AI'ın uydurma riski alınmaz; satıcının verdiği gerçek sürelerle doldurulur).
// Yalnız "Hakkımızda" metni AI ile yazılır, AI yoksa şablona düşülür.
// Müşteri ABD'li → metinler İngilizce. Satıcı girdileri HTML'e kaçışlanarak girer.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { escapeHtml } from "@/lib/shopify/product-copy";

// campaign-draft / ugc-script / product-copy ile aynı model (maliyet öncelikli)
const MODEL = "claude-haiku-4-5";

export const storeSetupInputSchema = z
  .object({
    storeName: z.string().trim().min(2).max(60),
    supportEmail: z.string().trim().email().max(120),
    niche: z.string().trim().max(120).optional().default(""),
    processingDaysMax: z.number().int().min(1).max(10),
    deliveryDaysMin: z.number().int().min(1).max(60),
    deliveryDaysMax: z.number().int().min(1).max(60),
    returnWindowDays: z.number().int().min(14).max(90),
    returnShippingPaidBy: z.enum(["customer", "store"]),
  })
  .refine((d) => d.deliveryDaysMin <= d.deliveryDaysMax, {
    message: "Teslimat süresinin alt sınırı üst sınırdan büyük olamaz",
    path: ["deliveryDaysMin"],
  });

export type StoreSetupInput = z.infer<typeof storeSetupInputSchema>;

/** Shopify ShopPolicyType değerleri (yalnız şablonla doldurduklarımız). */
export type PolicyType = "REFUND_POLICY" | "SHIPPING_POLICY" | "CONTACT_INFORMATION";

export interface StoreSetupContent {
  policies: Array<{ type: PolicyType; title: string; body: string }>;
  pages: Array<{ handle: string; title: string; body: string }>;
}

const p = (text: string) => `<p>${text}</p>`;
const h = (text: string) => `<h3>${text}</h3>`;
const ul = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;

/** Satıcı girdilerini HTML'e güvenli hale getirir (tek yerde). */
function safe(input: StoreSetupInput) {
  return {
    name: escapeHtml(input.storeName),
    email: escapeHtml(input.supportEmail),
    niche: escapeHtml(input.niche),
  };
}

export function buildRefundPolicy(input: StoreSetupInput): string {
  const s = safe(input);
  const returnShipping =
    input.returnShippingPaidBy === "store"
      ? "We cover the return shipping cost."
      : "Return shipping costs are paid by the customer and are non-refundable, unless the item arrived damaged, defective or incorrect.";
  return [
    p(`At ${s.name}, we want you to love your order. If something isn't right, you can request a return within <strong>${input.returnWindowDays} days</strong> of delivery.`),
    h("Eligibility"),
    ul([
      "Items must be unused, in their original condition and packaging.",
      "Proof of purchase (order number) is required.",
      "For hygiene reasons, opened personal-care items cannot be returned unless defective.",
    ]),
    h("How to start a return"),
    p(`Email us at <a href="mailto:${s.email}">${s.email}</a> with your order number and the reason for the return. We will reply with return instructions and the return address. Please do not send items back without contacting us first.`),
    h("Damaged, defective or wrong items"),
    p("If your item arrives damaged, defective or is not what you ordered, email us within 7 days of delivery with a photo. We will send a free replacement or issue a full refund — you do not need to return the item."),
    h("Return shipping"),
    p(returnShipping),
    h("Refunds"),
    p("Once we receive and inspect your return, we will notify you and refund the original payment method. Refunds usually appear within 5–10 business days, depending on your bank."),
    h("Cancellations"),
    p("You can cancel an order free of charge before it ships. Contact us as soon as possible."),
  ].join("");
}

export function buildShippingPolicy(input: StoreSetupInput): string {
  const s = safe(input);
  return [
    p(`${s.name} ships orders from our fulfillment partners' warehouses. A tracking number is provided whenever the carrier supports tracking.`),
    h("Processing time"),
    p(`Orders are processed within <strong>1–${input.processingDaysMax} business days</strong> (excluding weekends and holidays).`),
    h("Delivery time"),
    p(`Estimated delivery is <strong>${input.deliveryDaysMin}–${input.deliveryDaysMax} business days</strong> after the order ships. Delivery times are estimates and may vary due to carrier delays, customs or peak seasons.`),
    h("Tracking"),
    p("When tracking is available, you will receive it by email after your order ships. Tracking information may take 2–3 days to update."),
    h("Lost or late packages"),
    p(`If your order has not arrived within ${input.deliveryDaysMax + 10} business days of shipping, contact us at <a href="mailto:${s.email}">${s.email}</a> and we will investigate with the carrier and help resolve it.`),
    h("Address errors"),
    p("Please double-check your shipping address. We are not responsible for orders shipped to an incorrect address provided at checkout, but we will do our best to help."),
  ].join("");
}

export function buildContactInformation(input: StoreSetupInput): string {
  const s = safe(input);
  return p(`${s.name} — customer support: <a href="mailto:${s.email}">${s.email}</a>. We reply within 1–2 business days.`);
}

export function buildContactPage(input: StoreSetupInput): string {
  const s = safe(input);
  return [
    p(`Have a question about an order or a product? We're happy to help.`),
    p(`Email: <a href="mailto:${s.email}">${s.email}</a>`),
    p("Please include your order number if your question is about an order. We reply within 1–2 business days."),
  ].join("");
}

export function buildFaqPage(input: StoreSetupInput): string {
  const s = safe(input);
  const qa = (q: string, a: string) => `${h(q)}${p(a)}`;
  return [
    qa("How long does shipping take?", `Orders are processed within 1–${input.processingDaysMax} business days and usually arrive ${input.deliveryDaysMin}–${input.deliveryDaysMax} business days after shipping.`),
    qa("Will I get a tracking number?", "Whenever the carrier supports tracking, we email it to you after your order ships."),
    qa("Can I return my order?", `Yes, within ${input.returnWindowDays} days of delivery for unused items. See our Refund Policy for details.`),
    qa("What if my item arrives damaged?", "Email us a photo within 7 days of delivery and we'll send a replacement or a full refund."),
    qa("How can I contact you?", `Email <a href="mailto:${s.email}">${s.email}</a> — we reply within 1–2 business days.`),
  ].join("");
}

/** AI yoksa/başarısızsa kullanılan Hakkımızda metni. */
export function buildAboutFallback(input: StoreSetupInput): string {
  const s = safe(input);
  const focus = s.niche ? ` We focus on ${s.niche}.` : "";
  return [
    p(`Welcome to ${s.name}!${focus}`),
    p("We look for practical products that solve everyday problems and make life a little easier."),
    p(`Questions? We're real people and we read every message: <a href="mailto:${s.email}">${s.email}</a>.`),
  ].join("");
}

// Hakkımızda metninde tutulamayacak iddialar (kuruluş, kurucu, yer, ödül, müşteri sayısı,
// garanti, kargo/iade vaadi vb.). HERHANGİ bir rakam da reddedilir: yıl, sayı, gün, yüzde
// gibi doğrulanamayan her şey ya da iade politikasıyla çelişebilecek süreler.
const ABOUT_RISKY =
  /\d|\b(since|founded|founder|established|est\.|family[- ]owned|based in|located in|made in|award|certified|approved|thousands|millions|guarantee|warrant|money[- ]back|free shipping|fast shipping|satisfaction|returns?|refunds?|FDA|clinical|doctor|best|#1|number one)\b/i;

export function buildAboutPrompt(input: StoreSetupInput): string {
  return [
    "Write a short, warm 'About Us' page (2-3 short paragraphs, under 120 words) for a small US online store.",
    `Store name: ${input.storeName}`,
    `Niche: ${input.niche || "practical everyday products"}`,
    "Rules: plain text paragraphs separated by a blank line, no headings, no markdown, no emojis.",
    "Do NOT invent facts: no founding year, founder names, awards, certifications, customer counts,",
    "locations, guarantees or warranties. Focus on what the store offers and why.",
  ].join("\n");
}

/** AI çıktısını HTML paragraflara çevirir; riskli iddia varsa null (şablona düşülür). */
export function aboutTextToHtml(text: string): string | null {
  const paras = text
    .split(/\n\s*\n/)
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter((t) => t.length > 0)
    .slice(0, 4);
  if (paras.length === 0 || ABOUT_RISKY.test(text)) return null;
  return paras.map((t) => p(escapeHtml(t))).join("");
}

async function generateAboutPage(input: StoreSetupInput): Promise<string | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  try {
    const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1 });
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 400,
      messages: [{ role: "user", content: buildAboutPrompt(input) }],
    });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return aboutTextToHtml(text);
  } catch (err) {
    console.warn("[store-setup] Hakkımızda AI metni üretilemedi:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Tüm kurulum içeriği (önizleme ve uygulama aynı içeriği kullanır). */
export async function buildStoreSetupContent(input: StoreSetupInput): Promise<StoreSetupContent> {
  const about = (await generateAboutPage(input)) ?? buildAboutFallback(input);
  return {
    policies: [
      { type: "REFUND_POLICY", title: "Refund Policy", body: buildRefundPolicy(input) },
      { type: "SHIPPING_POLICY", title: "Shipping Policy", body: buildShippingPolicy(input) },
      { type: "CONTACT_INFORMATION", title: "Contact Information", body: buildContactInformation(input) },
    ],
    pages: [
      { handle: "about-us", title: "About Us", body: about },
      { handle: "faq", title: "FAQ", body: buildFaqPage(input) },
      { handle: "contact", title: "Contact", body: buildContactPage(input) },
    ],
  };
}
