// eBay ilanının son dokunuşu (kullanıcı ayarı, varsayılan kapalı) — saf.
// Item specifics'teki Brand/MPN'e DOKUNULMAZ: gerçek değer kalır, "Unbranded" yazılmaz.

import { realValue } from "@/lib/ebay/competitor-hints";
import { escapeHtml } from "@/lib/shopify/product-copy";

/** eBay Inventory API'de product.description en çok bu kadar karakterdir. */
export const DESCRIPTION_LIMIT = 4000;
const MAX_PHOTOS = 5;
const MIN_TITLE = 10;

export interface ListingStyle {
  ebayStripBrand: boolean;
  ebayPhotosInDescription: boolean;
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Markayı ("by X" / "from X" kalıbıyla) siler; marka geçmiyorsa metin aynen döner. */
function removeBrand(text: string, pattern: RegExp): string {
  const out = text.replace(pattern, "$1");
  if (out === text) return text;
  return out
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ");
}

/** Başlıkta kenarlarda kalan boşluk ve noktalama kırpılır. */
function cleanTitle(title: string, pattern: RegExp): string {
  const out = removeBrand(title, pattern);
  return out === title ? title : out.replace(/^[\s\-–—,.:;|/&]+|[\s\-–—,:;|/&]+$/g, "");
}

/** Açıklama parçası: kenar boşluğu korunur (en fazla tek); ayraç yalnız marka kenardaysa silinir. */
function cleanText(text: string, pattern: RegExp): string {
  let out = removeBrand(text, pattern);
  if (out === text) return text;
  out = out.trim();
  // Metin markayla başlıyor/bitiyorsa yanındaki ayraç da boşa kalır
  const hits = [...text.matchAll(pattern)];
  if (hits.some((m) => !text.slice(0, m.index + m[1].length).trim())) out = out.replace(/^[\-–—,:;|/]+\s*/, "");
  if (hits.some((m) => !text.slice(m.index + m[0].length).trim())) out = out.replace(/\s*[\-–—,:;|/]+$/, "");
  const lead = /^\s/.test(text) ? " " : "";
  const tail = /\s$/.test(text) ? " " : "";
  return out ? lead + out + tail : lead || tail;
}

export function stripOwnBrand(
  title: string,
  descriptionHtml: string,
  brand: string | null
): { title: string; description: string } {
  const real = realValue(brand);
  if (!real) return { title, description: descriptionHtml };
  const escaped = real.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // "for Acme" / "fits Acme" / "Acme-100" uyumluluk bilgisidir: silinmez
  const keep = "(?<!(?<![\\p{L}\\p{N}])(?:for|fits?|compatible\\s+with|works\\s+with|replaces)\\s+)";
  const pattern = new RegExp(
    `(^|[^\\p{L}\\p{N}])(?:(?:by|from)\\s+)?${keep}${escaped}(?:['’]s)?(?![\\p{L}\\p{N}]|-[\\p{L}\\p{N}])`,
    "giu"
  );
  const newTitle = cleanTitle(title, pattern);
  // Tek sayılı parçalar etiket: onlara dokunulmaz, yalnız görünen metin işlenir
  const description = descriptionHtml
    .split(/(<[^>]*>)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      const text = unescapeHtml(part);
      const out = cleanText(text, pattern);
      return out === text ? part : escapeHtml(out);
    })
    .join("");
  return { title: newTitle.length >= MIN_TITLE ? newTitle : title, description };
}

/** Açıklamaya en fazla 5 https görseli ekler; 4000 karakteri aşacak görsel eklenmez (HTML kesilmez). */
export function addPhotosToDescription(descriptionHtml: string, imageUrls: string[], altText: string): string {
  const alt = escapeHtml(altText);
  let photos = "";
  for (const url of imageUrls.filter((u) => /^https:\/\//i.test(u)).slice(0, MAX_PHOTOS)) {
    const img = `<img src="${escapeHtml(url)}" alt="${alt}" style="max-width:100%;height:auto;display:block;margin:12px auto">`;
    if (descriptionHtml.length + photos.length + img.length > DESCRIPTION_LIMIT) break;
    photos += img;
  }
  if (!photos) return descriptionHtml;
  const end = descriptionHtml.lastIndexOf("</div>");
  const at = end < 0 ? descriptionHtml.length : end;
  return descriptionHtml.slice(0, at) + photos + descriptionHtml.slice(at);
}

/** Ayarları sırayla uygular (önce marka, sonra fotoğraf); ikisi de kapalıysa aynı nesne döner. */
export function finishListing<T extends { title: string; description: string }>(
  content: T,
  brand: string | null,
  imageUrls: string[],
  style: ListingStyle | null | undefined
): T {
  let out = content;
  if (style?.ebayStripBrand) out = { ...out, ...stripOwnBrand(out.title, out.description, brand) };
  if (style?.ebayPhotosInDescription) {
    out = { ...out, description: addPhotosToDescription(out.description, imageUrls, out.title) };
  }
  return out;
}
