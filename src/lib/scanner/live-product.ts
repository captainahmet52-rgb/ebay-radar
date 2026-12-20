// CANLI Amazon ürün okuması (sipariş doğrulama, ilan eşleştirme, panel butonları): harici scraper yok —
// VDS ürün-verisi eklentisinin okuduğu sayfa (ScanRequest "product") kullanılır. Stok/fiyat yorumu
// normalizeExtensionStock'ta TEK yerde kalır. Veri henüz yoksa sıraya alınır ve Pending fırlatılır;
// okunamayan/yanlış sayfa verisi ASLA döndürülmez (oversell koruması).

import { prisma } from "@/lib/prisma";
import { enqueueRequests } from "@/lib/scanner/requests";
import { normalizeExtensionStock } from "@/lib/scanner/normalize";
import type { ScraperResult } from "@/types";

/** Eklenti henüz (yeterince taze) okumadı; birazdan tekrar sorulmalı. */
export class AmazonDataPendingError extends Error {
  constructor() {
    super("Amazon verisi VDS eklentisinden bekleniyor");
    this.name = "AmazonDataPendingError";
  }
}

/** Eklenti sayfayı okudu ama sonuç güvenilmez (başka varyasyon / okunamayan sayfa). */
export class AmazonDataUnreadableError extends Error {
  constructor(reason: string) {
    super(`Amazon sayfası okunamadı: ${reason}`);
    this.name = "AmazonDataUnreadableError";
  }
}

/** Panel/API için kullanıcıya gösterilen bekleme mesajı (HTTP 409). */
export const AMAZON_PENDING_MESSAGE = "Ürün bilgisi VDS eklentisinden isteniyor, birkaç dakika sonra tekrar dene";

export interface LiveReadOptions {
  /** Bu andan ÖNCE okunmuş sonuç kabul edilmez. */
  since: Date;
  /** Kuyruk önceliği: "order" > "listing" > diğerleri. */
  source: string;
}

function interpret(asin: string, result: unknown): ScraperResult {
  if (!result || typeof result !== "object") throw new AmazonDataUnreadableError("bozuk sonuç");
  const r = result as Record<string, unknown>;
  // Gerçek 404: ürün yok → stokta değil
  if (r.notFound === true) return normalizeExtensionStock({ asin, hasBuyBox: false, notFound: true });
  if (r.page_ok === false) throw new AmazonDataUnreadableError(String(r.page_note ?? "sayfa açılmadı"));
  // Başka varyasyon sayfasına yönlenmiş: o verinin bu ürünle ilgisi yok
  if (r.redirected === true || (typeof r.final_asin === "string" && r.final_asin.toUpperCase() !== asin)) {
    throw new AmazonDataUnreadableError("başka varyasyona yönlendi");
  }
  const hasBuyBox = r.buybox_present === true;
  const images = Array.isArray(r.images) ? r.images : [];
  const scraped = normalizeExtensionStock({
    asin,
    title: typeof r.title === "string" ? r.title : null,
    imageUrl: typeof images[0] === "string" ? images[0] : null,
    // Yalnız buy-box fiyatı: "diğer satıcılar" fiyatı stok sayılmasın (stock eklentisiyle aynı kural)
    priceText: hasBuyBox && typeof r.price_text === "string" ? r.price_text : null,
    availabilityText: typeof r.availability_text === "string" ? r.availability_text : null,
    hasBuyBox,
    buyingChoicesOnly: !hasBuyBox && r.see_all_buying_options === true,
    isPrime: hasBuyBox ? r.prime === true : undefined,
  });
  if (scraped.stockStatus === "unknown" && scraped.price === null) throw new AmazonDataUnreadableError("stok/fiyat okunamadı");
  return scraped;
}

/** @throws AmazonDataPendingError veri yok/eski (sıraya alınır); AmazonDataUnreadableError güvenilmez sayfa. */
export async function readLiveAmazonProduct(asin: string, market: string, opts: LiveReadOptions): Promise<ScraperResult> {
  const value = asin.toUpperCase();
  const row = await prisma.scanRequest.findUnique({
    where: { kind_market_value: { kind: "product", market, value } },
    select: { status: true, result: true, doneAt: true },
  });
  if (row?.status === "done" && row.doneAt && row.doneAt >= opts.since) return interpret(value, row.result);
  await enqueueRequests("product", market, [value], opts.source, { freshAfter: opts.since });
  throw new AmazonDataPendingError();
}

/** Mevcut sonuç ne olursa olsun yeni bir okuma ister (okunamayan sayfa için sınırlı yeniden deneme). */
export async function requestFreshAmazonReading(asin: string, market: string, source: string): Promise<void> {
  await enqueueRequests("product", market, [asin.toUpperCase()], source, { freshAfter: new Date() });
}

export interface WaitPolicy {
  maxWaits: number;
  /** Bu bekleme sayısına ulaşınca (bir kez) bildirim gerekir. */
  notifyAt?: number;
}

/** Sınırlı bekle-tekrar-dene planı (saf): sayaç artar, eşikte bir kez bildirim, limitte vazgeç. */
export function planLiveWait(waits: number, policy: WaitPolicy): { giveUp: boolean; notify: boolean; waits: number } {
  const next = waits + 1;
  return { giveUp: next >= policy.maxWaits, notify: next === policy.notifyAt, waits: next };
}
