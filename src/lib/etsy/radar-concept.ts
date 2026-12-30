import { keywordHint, parseEtsyCopy, type EtsyCopy } from "@/lib/etsy/photo-core";

// Radar'ın istediği sınırlar (R: EtsyConceptRequestSchema)
const AVOID_MAX_ITEMS = 250;
const AVOID_ITEM_MAX_CHARS = 300;
const DETAIL_MAX_CHARS = 3000;
// Radar'da AI kuyruğu seri çalışır; sıra bekleyen istek uzun sürebilir.
const RADAR_TIMEOUT_MS = 240_000;

// Radar'daki kategori adları; eşleşmeyenler sinyalsiz (null) gider.
const RADAR_CATEGORY: Record<string, string> = {
  Crochet: "tığ işi",
  "Punch Needle": "punch",
  "3D": "3D Baskı",
  "Metal Wall Art": "Metal Kesim Tablo",
};

export function isRadarConceptConfigured(): boolean {
  return !!process.env.RADAR_API_URL?.trim() && !!process.env.RADAR_APP_PASSWORD?.trim();
}

export async function fetchRadarConcept(input: {
  category: string;
  product: string;
  productDetail: string;
  avoid: string[];
  keywords?: string[];
  /** Çok satanlar satırı (topSellerHint) */
  trend?: string;
}): Promise<{ idea: { subject: string; details: string }; copy: EtsyCopy }> {
  const baseUrl = (process.env.RADAR_API_URL ?? "").trim().replace(/\/+$/, "");
  const password = (process.env.RADAR_APP_PASSWORD ?? "").trim();
  // Radar şemasını değiştirmemek için çok satanlar ve kelimeler productDetail'e eklenir.
  const hint = (input.trend ?? "") + keywordHint(input.keywords);
  const res = await fetch(`${baseUrl}/api/etsy/concept`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${Buffer.from(`:${password}`, "utf-8").toString("base64")}`,
    },
    body: JSON.stringify({
      category: RADAR_CATEGORY[input.category] ?? null,
      product: input.product,
      // Üretim kuralları kesilmez; sığmayan kelimeler ipucunun sonundan düşer.
      productDetail: hint ? (input.productDetail + hint).slice(0, DETAIL_MAX_CHARS) : input.productDetail,
      // avoid yeniden eskiye sıralı gelir; kırpınca en yeniler kalır.
      avoid: input.avoid.slice(0, AVOID_MAX_ITEMS).map((item) => item.slice(0, AVOID_ITEM_MAX_CHARS)),
    }),
    signal: AbortSignal.timeout(RADAR_TIMEOUT_MS),
  });
  // Hata mesajına URL/parola girmesin: yalnız HTTP durumu.
  if (!res.ok) throw new Error(`Radar HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as { success?: unknown; data?: Record<string, unknown> | null } | null;
  const d = body?.data;
  if (body?.success !== true || !d || ![d.subject, d.details, d.title, d.description].every((v) => typeof v === "string")) {
    throw new Error(`Radar HTTP ${res.status}: geçersiz yanıt`);
  }
  return {
    idea: { subject: d.subject as string, details: d.details as string },
    copy: parseEtsyCopy(JSON.stringify({ title: d.title, description: d.description, tags: d.tags })),
  };
}
