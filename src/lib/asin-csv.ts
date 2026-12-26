// ASIN ve "ilan no + ASIN" ayıklama — saf, sunucu ve istemci ortak kullanır.
import { parseCsv } from "@/lib/csv";

// Yalnız gerçek biçim: B0… ya da ISBN (9 rakam + rakam/X). "automotive" gibi kelimeler ASIN değil.
const ASIN = /^(B0[A-Z0-9]{8}|\d{9}[\dX])$/i;
const ASIN_URL = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i;

function scan(text: string, seen: Set<string>): void {
  for (const token of text.split(/[\s,;"'<>|]+/)) {
    // Adreste yalnız /dp/ ya da /gp/product/ sonrası alınır (sorgu parametreleri değil)
    const url = token.match(ASIN_URL);
    if (url) seen.add(url[1].toUpperCase());
    else if (!token.includes("://") && !token.includes("amazon.")) {
      for (const part of token.split(/[^A-Za-z0-9]+/)) if (ASIN.test(part)) seen.add(part.toUpperCase());
    }
  }
}

/** "ASIN" başlıklı sütun varsa yalnız o sütun; yoksa bütün metin. Tekil, sırayı korur. */
export function extractAsins(text: string): string[] {
  const seen = new Set<string>();
  const rows = parseCsv(text);
  const col = rows[0]?.findIndex((h) => h.toLowerCase() === "asin") ?? -1;
  if (col >= 0) for (const row of rows.slice(1)) scan(row[col] ?? "", seen);
  else scan(text, seen);
  return Array.from(seen);
}

const ITEM_HEADERS = new Set(["itemid", "itemnumber", "itemno", "ilanno", "ilannumarasi", "ebayilanno", "ebayilannumarasi", "ebayitem", "ebayitemid", "ebayitemnumber", "ebayitemno"]);

const headerKey = (h: string) =>
  h.replace(/İ/g, "i").toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/[^a-z0-9]/g, "");

export interface ItemAsin {
  itemId: string;
  asin: string;
}

/** CSV'den (eBay ilan no, ASIN) çiftleri. Aynı ilan iki farklı ASIN ile geçerse ikisi de atlanır. */
export function extractPairs(text: string): { pairs: ItemAsin[]; invalid: number } {
  const rows = parseCsv(text);
  const keys = (rows[0] ?? []).map(headerKey);
  const itemCol = keys.findIndex((k) => ITEM_HEADERS.has(k));
  const asinCol = keys.indexOf("asin");
  const hasHeader = itemCol >= 0 || asinCol >= 0;

  const byItem = new Map<string, Set<string>>();
  const rowCount = new Map<string, number>();
  let invalid = 0;
  for (const row of rows.slice(hasHeader ? 1 : 0)) {
    const itemId = itemCol >= 0 ? (row[itemCol] ?? "") : (row.find((c) => /^\d{12}$/.test(c)) ?? "");
    const asins = extractAsins(asinCol >= 0 ? (row[asinCol] ?? "") : row.join(" "));
    if (!/^\d{9,15}$/.test(itemId) || asins.length !== 1) {
      invalid++;
      continue;
    }
    byItem.set(itemId, (byItem.get(itemId) ?? new Set()).add(asins[0]));
    rowCount.set(itemId, (rowCount.get(itemId) ?? 0) + 1);
  }

  const pairs: ItemAsin[] = [];
  for (const [itemId, asins] of byItem) {
    if (asins.size === 1) pairs.push({ itemId, asin: [...asins][0] });
    else invalid += rowCount.get(itemId) ?? 0;
  }
  return { pairs, invalid };
}
