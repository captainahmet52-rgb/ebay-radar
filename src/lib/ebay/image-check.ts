// ÜRETİLEN GÖRSELLERİN KONTROLÜ — ilan otomatik yayına çıktığı için gözle bakan yok.
// Gerçek ürün fotoğrafı + üretilen görseller tek bir tabloda birleştirilir ve görsel
// okuyabilen modele sorulur: yazılar doğru mu, ürün aynı mı, sahne mümkün mü?
// Beklenen yazılar modele SÖYLENMEZ: söylenirse görmeden onları tekrarlar, hata yakalanmaz.
// shortcut: yazı hatasını güvenle, ürün/şekil hatasını yalnız kabaysa yakalar (2026-12-28 denemesi:
// 2 ince şekil hatasının ikisi de kaçtı); daha iyi görsel okuyan model bağlanınca güçlenir.

import sharp from "sharp";
import { z } from "zod";
import { generateText } from "@/lib/ai/text-llm";
import { extractJson } from "@/lib/shopify/product-copy";

const MODEL = "claude-haiku-4-5";
const MAX_TOKENS = 4000;
const CHECK_ATTEMPTS = 2;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const COLUMNS = 4;
const TILE = 640;
const GAP = 16;

export interface CheckItem {
  index: number;
  /** Görselde olması gereken yazılar; boş = yazısız görsel. */
  texts: string[];
}

export interface CheckResult {
  ok: boolean;
  reason: string;
}

const AnswerSchema = z.object({
  tiles: z.array(
    z.object({
      index: z.coerce.number().int(),
      texts: z.array(z.string()),
      sameProduct: z.boolean(),
      physical: z.boolean(),
      problem: z.string().nullish(),
    })
  ),
});

export function buildCheckPrompt(count: number): string {
  return [
    `The picture is a contact sheet, ${COLUMNS} tiles per row, counted from left to right, then row by row, starting at 0.`,
    `Tile 0 (top left) is a REAL photo of a product (REFERENCE). Tiles 1 to ${count} are generated advertising pictures of it.`,
    "You are a strict quality inspector. Look at every tile 1.." + count + " and answer with JSON only:",
    '{"tiles":[{"index":1,"texts":["..."],"sameProduct":true,"physical":true,"problem":""}]}',
    "- texts: every caption, headline, label or badge text ADDED to the picture, copied letter by letter exactly as",
    "  you see it, including spelling mistakes. Do not correct anything. Leave out anything",
    "  printed on the product itself (display digits, brand mark, scale). No added text: [].",
    "- sameProduct: false when the product's shape, colours, parts or number of parts differ from REFERENCE, or a part",
    "  is missing or invented. Another angle, light, scale, item placed on it, arrows, glow or faint motion ghosts are fine.",
    "  A state that REFERENCE does not show (folded, open) is fine when the parts match.",
    "- physical: false when the scene is impossible or the product is used wrongly (something passes through something",
    "  else, floats, sits on the outside of a part it should be on, extra fingers or limbs).",
    "- problem: short reason when something is false, else empty.",
  ].join("\n");
}

/** Kelimeler sırasız karşılaştırılır: model satırları farklı bölebilir (saf). */
function sortedWords(texts: string[]): string {
  return (texts.join(" ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).sort().join(" ");
}

/** Model yanıtını beklenenle karşılaştırır (saf); eksik kare varsa yanıt kullanılamaz → hata. */
export function judgeTiles(raw: string, items: CheckItem[]): CheckResult[] {
  const { tiles } = AnswerSchema.parse(JSON.parse(extractJson(raw)));
  return items.map((item) => {
    const tile = tiles.find((t) => t.index === item.index);
    if (!tile) throw new Error(`Kontrol yanıtında ${item.index}. görsel yok`);
    if (!tile.sameProduct) return { ok: false, reason: `ürün farklı: ${tile.problem ?? ""}` };
    if (!tile.physical) return { ok: false, reason: `sahne hatalı: ${tile.problem ?? ""}` };
    if (sortedWords(tile.texts) !== sortedWords(item.texts)) {
      return { ok: false, reason: `yazı farklı: ${tile.texts.join(" | ")}` };
    }
    return { ok: true, reason: "" };
  });
}

async function download(url: string): Promise<Buffer> {
  if (!url.startsWith("https://")) throw new Error("Görsel adresi https olmalı");
  const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Görsel indirilemedi (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** İlk görsel referans (0), sonrakiler 1..n: soldan sağa tek tablo → data URL. */
export async function buildSheet(images: Buffer[]): Promise<string> {
  const tiles = await Promise.all(
    images.map((img) =>
      sharp(img).resize(TILE, TILE, { fit: "contain", background: "#fff" }).flatten({ background: "#fff" }).png().toBuffer()
    )
  );
  const step = TILE + GAP;
  const sheet = await sharp({
    create: { width: COLUMNS * step, height: Math.ceil(tiles.length / COLUMNS) * step, channels: 3, background: "#444" },
  })
    .composite(tiles.map((input, i) => ({ input, left: (i % COLUMNS) * step, top: Math.floor(i / COLUMNS) * step })))
    .jpeg({ quality: 85 })
    .toBuffer();
  return `data:image/jpeg;base64,${sheet.toString("base64")}`;
}

/** Üretilen görselleri referansla karşılaştırır; sonuç girişle aynı sırada. Kontrol yapılamazsa fırlatır. */
export async function checkImages(
  referenceUrl: string,
  images: { url: string; texts: string[] }[]
): Promise<CheckResult[]> {
  // CDN erken sorgulanan adreste 404'ü saklayabiliyor → üretilenlere ?v eklenir
  const urls = [referenceUrl, ...images.map((i) => `${i.url}${i.url.includes("?") ? "&" : "?"}v=${Date.now()}`)];
  const sheet = await buildSheet(await Promise.all(urls.map(download)));
  const items = images.map((img, i) => ({ index: i + 1, texts: img.texts }));
  let lastError: unknown;
  for (let attempt = 0; attempt < CHECK_ATTEMPTS; attempt++) {
    try {
      const raw = await generateText({
        prompt: buildCheckPrompt(items.length),
        images: [sheet],
        maxTokens: MAX_TOKENS,
        anthropicModel: MODEL,
      });
      return judgeTiles(raw, items);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Görsel kontrolü yapılamadı: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}
