// Aynı ürünün renk/beden/adet varyantlarını tek "aile"de toplar (SAF, DB yok).
// Amaç: bir mağazaya aynı ürünün 13 rengi / 5 boyutu yüklenmesin (eBay'de kopya ilan görünür,
// satıcı hesabını da yorar). Anahtar: başlıktan renk/ölçü/adet/dolgu kelimeleri atılıp kalan
// ilk birkaç kelime.

import { normalizeBrand } from "@/lib/ebay/vero";

/**
 * Anahtardaki kelime sayısı. 5: gerçek Amazon Basics küp başlıkları ("Cubes Organizer" / "Cube Bins
 * Organizer" / "Bins Organizer") ilk 5 kelimede ("amazon basic collapsible fabric storage") birleşir;
 * farklı ürünler (aynı markanın ayakkabı düzenleyicisi vs. küp kutusu) ise 3. kelimede ayrışır.
 */
const KEY_TOKENS = 5;
const MIN_TOKENS = 2;

const COLOR_WORDS = [
  "black", "white", "gray", "grey", "beige", "navy", "red", "blue", "green", "brown", "pink", "purple",
  "yellow", "orange", "silver", "gold", "clear", "ivory", "cream", "khaki", "tan", "charcoal", "light",
  "dark", "multicolor", "multicolored", "assorted", "asstd", "stripe", "striped", "geometric", "teal",
  "turquoise", "maroon", "burgundy", "olive", "coral", "lavender", "copper", "bronze",
  "camel", "taupe", "aqua",
];
const SIZE_WORDS = [
  "xs", "s", "m", "l", "xl", "xxl", "xxxl", "small", "medium", "large", "big", "tall", "regular", "fit",
  "inch", "inches", "ft", "cm", "mm", "oz", "lb", "lbs",
];
const PACK_WORDS = ["pack", "packs", "pc", "pcs", "piece", "pieces", "count", "set", "sets", "multipack", "multipacks"];
const STOPWORDS = ["a", "an", "and", "the", "for", "with", "of", "in", "on", "to", "by", "available", "mens", "men", "womens", "women"];

const DROP = new Set<string>([...COLOR_WORDS, ...SIZE_WORDS, ...PACK_WORDS, ...STOPWORDS]);
const PLURAL_MIN_LENGTH = 4;

function singularize(token: string): string {
  return token.length >= PLURAL_MIN_LENGTH && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token;
}

/** Başlıktan aile anahtarı; yeterli ayırt edici kelime yoksa null (null anahtar asla tekilleştirilmez). */
export function variantFamilyKey(title: string | null): string | null {
  if (!title) return null;
  const tokens = normalizeBrand(title)
    .split(" ")
    .filter((t) => t && !/\d/.test(t) && !DROP.has(t))
    .map(singularize);
  if (tokens.length < MIN_TOKENS) return null;
  return tokens.slice(0, KEY_TOKENS).join(" ");
}
