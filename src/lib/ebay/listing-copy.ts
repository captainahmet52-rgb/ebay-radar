// eBay İLAN METNİ — Amazon başlığı/açıklaması eBay'e OLDUĞU GİBİ gitmez.
// Model; 80 karakterlik arama dostu başlık, HTML açıklama ve kategorinin item
// specifics (Brand, Color, Material…) değerlerini Amazon verisinden yazar.
//
// Kurallar: Amazon/marketplace adı YOK, veride olmayan özellik UYDURMA YOK, sağlık
// iddiası / kargo süresi / garanti vaadi YOK (product-copy.ts RISKY_CLAIMS ortak).
// SELECTION_ONLY özelliklerde yalnız eBay'in izin verdiği değerler kabul edilir.
// ANTHROPIC_API_KEY yoksa / üretim patlarsa kural tabanlı metne düşülür — ilan durmaz.
// EBAY_DE için metin Almanca yazılır.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import {
  RISKY_CLAIMS,
  cleanSupplierTitle,
  escapeHtml,
  extractJson,
  truncateAtWord,
} from "@/lib/shopify/product-copy";
import type { AmazonDetails } from "@/lib/amazon-details";
import type { CategoryAspect } from "@/lib/ebay/taxonomy";

// product-copy ile aynı model (sahibin maliyet-öncelikli kararı)
const MODEL = "claude-haiku-4-5";
const MAX_TOKENS = 2500;

export const EBAY_TITLE_MAX = 80;
const MAX_BULLETS = 8;
const MAX_ASPECTS_IN_PROMPT = 30;
const MAX_VALUES_SHOWN = 25;
const ASPECT_VALUE_MAX = 65; // eBay aspect değeri üst sınırı
const NOT_APPLICABLE = "Does Not Apply";

export interface EbayCopyInput {
  amazonTitle: string;
  details: AmazonDetails | null;
  aspects: CategoryAspect[];
  language: "en" | "de";
}

export interface EbayCopy {
  title: string;
  description: string; // HTML (kaçışlanmış)
  aspects: Record<string, string[]>;
}

const RawSchema = z.object({
  title: z.string(),
  intro: z.string(),
  bullets: z.array(z.string()).max(15),
  details: z.string().optional().default(""),
  aspects: z.record(z.union([z.string(), z.array(z.string())])).optional().default({}),
});

const MARKETPLACE_NAMES = /\b(amazon|amazon\.com|prime|aliexpress|temu|walmart)\b/gi;

export function languageFor(marketplace: string): "en" | "de" {
  return marketplace === "EBAY_DE" ? "de" : "en";
}

function stripMarketplaces(text: string): string {
  return text.replace(MARKETPLACE_NAMES, "").replace(/\s{2,}/g, " ").trim();
}

/** Prompt'a girecek kategori özellikleri: önce zorunlu, sonra önerilen (saf). */
export function selectPromptAspects(aspects: CategoryAspect[]): CategoryAspect[] {
  const rank = (a: CategoryAspect) =>
    a.aspectConstraint.aspectRequired ? 0 : a.aspectConstraint.aspectUsage === "RECOMMENDED" ? 1 : 2;
  return [...aspects].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_ASPECTS_IN_PROMPT);
}

function describeAspect(a: CategoryAspect): string {
  const req = a.aspectConstraint.aspectRequired ? " (REQUIRED)" : "";
  const multi = a.aspectConstraint.itemToAspectCardinality === "MULTI" ? " [multiple values ok]" : "";
  const values = a.aspectValues?.map((v) => v.localizedValue) ?? [];
  if (a.aspectConstraint.aspectMode === "SELECTION_ONLY" && values.length) {
    return `- ${a.localizedAspectName}${req}${multi}: choose ONLY from [${values.slice(0, MAX_VALUES_SHOWN).join(" | ")}]`;
  }
  const examples = values.length ? ` e.g. ${values.slice(0, 8).join(", ")}` : "";
  return `- ${a.localizedAspectName}${req}${multi}: free text${examples}`;
}

export function buildEbayCopyPrompt(input: EbayCopyInput): string {
  const d = input.details;
  const specs = d ? Object.entries(d.specs).slice(0, 30).map(([k, v]) => `  ${k}: ${v}`) : [];
  const lang = input.language === "de" ? "German (Germany)" : "English";
  return [
    `You write eBay listings. Write everything in ${lang}.`,
    "",
    "PRODUCT DATA (source of truth — use ONLY these facts):",
    `- Source title: ${input.amazonTitle}`,
    `- Brand: ${d?.brand ?? "unknown"}`,
    ...(d?.bullets.length ? ["- Feature bullets:", ...d.bullets.map((b) => `  * ${b}`)] : []),
    ...(specs.length ? ["- Specifications:", ...specs] : []),
    "",
    "CATEGORY ITEM SPECIFICS (fill as many as the data supports):",
    ...selectPromptAspects(input.aspects).map(describeAspect),
    "",
    "RULES:",
    `- title: max ${EBAY_TITLE_MAX} characters, eBay search optimized: brand (if known) + product type +`,
    "  key features/specs buyers search for (size, capacity, color, compatibility). No ALL CAPS,",
    "  no emojis, no symbols like ! * ~, no words like 'new', 'hot', 'best', 'free shipping', 'L@@K'.",
    "- intro: 2-3 clear sentences on what it is and the main benefit.",
    `- bullets: 4-${MAX_BULLETS} short benefit-first points based on the data.`,
    "- details: 1-2 sentences on who it is for / use cases (may be empty).",
    "- aspects: object of aspect name -> value or array of values. ONLY values supported by the",
    "  product data; skip an aspect if unknown (do NOT guess). For 'choose ONLY from' aspects use",
    "  an exact value from the list.",
    "- NEVER mention Amazon, Prime, other marketplaces, sellers, shipping times, free shipping,",
    "  returns, guarantees, warranties, certifications not in the data, or health/medical claims.",
    "",
    "Return ONLY raw JSON (no markdown):",
    `{"title":"...","intro":"...","bullets":["..."],"details":"...","aspects":{"Brand":"...","Color":["..."]}}`,
  ].join("\n");
}

function normalizeAspectValues(raw: string | string[]): string[] {
  const list = Array.isArray(raw) ? raw : [raw];
  const out: string[] = [];
  for (const v of list) {
    const t = stripMarketplaces(String(v)).slice(0, ASPECT_VALUE_MAX).trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * Modelin aspect'lerini kategori kurallarına göre süzer ve zorunlu olanları
 * tamamlar (saf). Bilinmeyen ad atılır; SELECTION_ONLY'de liste dışı değer atılır;
 * SINGLE kardinalitede tek değer kalır; zorunlu eksikler güvenli varsayılanla dolar.
 */
export function finalizeAspects(
  proposed: Record<string, string | string[]>,
  aspects: CategoryAspect[],
  brand: string | null
): Record<string, string[]> {
  const byName = new Map(aspects.map((a) => [a.localizedAspectName.toLowerCase(), a]));
  const out: Record<string, string[]> = {};

  for (const [name, raw] of Object.entries(proposed)) {
    const def = byName.get(name.toLowerCase());
    if (!def) continue;
    let values = normalizeAspectValues(raw);
    const allowed = def.aspectValues?.map((v) => v.localizedValue) ?? [];
    if (def.aspectConstraint.aspectMode === "SELECTION_ONLY" && allowed.length) {
      values = values
        .map((v) => allowed.find((a) => a.toLowerCase() === v.toLowerCase()))
        .filter((v): v is string => Boolean(v));
    }
    if (def.aspectConstraint.itemToAspectCardinality !== "MULTI") values = values.slice(0, 1);
    if (values.length) out[def.localizedAspectName] = values;
  }

  for (const def of aspects) {
    if (!def.aspectConstraint.aspectRequired || out[def.localizedAspectName]) continue;
    const lower = def.localizedAspectName.toLowerCase();
    if (lower === "brand" || lower === "marke") out[def.localizedAspectName] = [brand ?? "Unbranded"];
    else out[def.localizedAspectName] = [NOT_APPLICABLE];
  }
  return out;
}

export function renderEbayDescription(title: string, intro: string, bullets: string[], details: string): string {
  const items = bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("");
  return [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:900px">`,
    `<h2 style="font-size:20px">${escapeHtml(title)}</h2>`,
    `<p>${escapeHtml(intro)}</p>`,
    items ? `<ul>${items}</ul>` : "",
    details ? `<p>${escapeHtml(details)}</p>` : "",
    `</div>`,
  ].join("");
}

/** Model yanıtını doğrular, sınırlara çeker ve son metni üretir (saf). */
export function parseEbayCopy(text: string, input: EbayCopyInput): EbayCopy {
  const raw = RawSchema.parse(JSON.parse(extractJson(text)));
  const title = truncateAtWord(stripMarketplaces(raw.title).replace(/[!*~]+/g, ""), EBAY_TITLE_MAX);
  const intro = stripMarketplaces(raw.intro);
  const bullets = raw.bullets
    .map((b) => stripMarketplaces(b.replace(/^[\s•\-*✓✅]+/, "")))
    .filter((b) => b.length >= 5)
    .slice(0, MAX_BULLETS);
  const details = stripMarketplaces(raw.details ?? "");
  if (title.length < 10) throw new Error("Başlık çok kısa");
  if (intro.length < 20 || bullets.length < 2) throw new Error("Açıklama eksik");
  const risky = [title, intro, details, ...bullets].join("\n").match(RISKY_CLAIMS)?.[0];
  if (risky) throw new Error(`Riskli vaat içeriyor: "${risky}"`);
  return {
    title,
    description: renderEbayDescription(title, intro, bullets, details),
    aspects: finalizeAspects(raw.aspects ?? {}, input.aspects, input.details?.brand ?? null),
  };
}

/** AI yokken / patlayınca: temizlenmiş başlık + Amazon maddeleri (saf). */
export function fallbackEbayCopy(input: EbayCopyInput): EbayCopy {
  const title = truncateAtWord(stripMarketplaces(cleanSupplierTitle(input.amazonTitle)), EBAY_TITLE_MAX);
  const bullets = (input.details?.bullets ?? []).map(stripMarketplaces).slice(0, MAX_BULLETS);
  const intro = stripMarketplaces(input.amazonTitle);
  return {
    title: title || input.amazonTitle.slice(0, EBAY_TITLE_MAX),
    description: renderEbayDescription(title, intro, bullets, ""),
    aspects: finalizeAspects(
      input.details?.brand ? { Brand: input.details.brand } : {},
      input.aspects,
      input.details?.brand ?? null
    ),
  };
}

export function isEbayCopyConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function generateEbayCopy(input: EbayCopyInput): Promise<EbayCopy> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY tanımlı değil");
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
  const prompt = buildEbayCopyPrompt(input);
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
      return parseEbayCopy(text, input);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`eBay metni üretilemedi: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}
