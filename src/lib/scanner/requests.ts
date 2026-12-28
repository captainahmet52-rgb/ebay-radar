// Ürün verisi (ASIN sayfası) + ASIN toplayıcı (anahtar kelime araması) kuyruğu.
// Radar istekleri buraya yazar (x-radar-key), eklentiler kiralayıp işler, Radar sonucu okur.

import { createHash, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { chunk } from "@/lib/batch";
import { recordWork, type ScannerAgentRow } from "@/lib/scanner/agents";
import { sanitizeEbaySales } from "@/lib/scanner/ebay-sales";
import { sanitizeEbaySearch } from "@/lib/scanner/ebay-search";
import { deliveryDaysFromResult } from "@/lib/scanner/delivery-days";

export type RequestKind = "product" | "keyword" | "ebay_sales" | "ebay_search";
export const ROLE_KIND: Record<string, RequestKind | undefined> = { product: "product", asin: "keyword", ebay_sales: "ebay_sales" };

/** Radar'ın ?kind= değeri → kuyruk türü; bilinmeyen değer ürün verisine düşer (eski davranış). */
export function kindFromParam(v: string | null): RequestKind {
  return v === "keyword" || v === "ebay_sales" || v === "ebay_search" ? v : "product";
}

export function versionAtLeast(version: string | null | undefined, min: string): boolean {
  if (!version) return false;
  const parse = (v: string) => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
    return m ? m.slice(1).map(Number) : null;
  };
  const a = parse(version);
  const b = parse(min);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}
const LEASE_MS = 15 * 60_000;
/** Aynı istek bu kadar süre içinde tekrar gelirse yeniden taranmaz (sonuç taze). */
const FRESH_MS = 24 * 3600_000;
/** Takip edilen mağazaların satış sayfası gün boyu izlenir: 6 saatte bir yeniden okunur. */
const SELLER_FRESH_MS = 6 * 3600_000;
const MAX_ATTEMPTS = 3;
/** Radar tek istekte en fazla bu kadar değer sorabilir. */
const MAX_RESULT_VALUES = 200;

export function radarKeyOk(req: NextRequest): boolean {
  const expected = process.env.RADAR_SCAN_KEY;
  const got = req.headers.get("x-radar-key");
  if (!expected || !got) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(got).digest();
  return timingSafeEqual(a, b);
}

export function cleanValue(kind: RequestKind, v: string): string | null {
  const t = v.trim();
  if (kind === "ebay_sales") return /^\d{9,15}$/.test(t) ? t : null;
  if (kind === "product") return /^[A-Z0-9]{10}$/i.test(t) ? t.toUpperCase() : null;
  const k = t.replace(/\s+/g, " ").toLowerCase();
  if (kind === "ebay_search" && k.includes(",")) return null;
  if (kind === "ebay_search" && k.startsWith("seller:")) return /^seller:[a-z0-9][a-z0-9._*!-]{1,63}$/.test(k) ? k : null;
  return k.length >= 2 && k.length <= 80 ? k : null;
}

export interface EnqueueOptions {
  /** Bu tarihten ESKİ "done" satır yeniden sıraya alınır (varsayılan: 24 saat kuralı). */
  freshAfter?: Date;
}

/** Sipariş > ilan > diğerleri: bekleyen satırın kaynağı yalnız yukarı çıkar, order asla listing'e inmez. */
const URGENT_SOURCES = ["order", "listing"];
const EBAY_SEARCH_MIN_EXTENSION_VERSION = "1.2.1"; // eBay arama kartı ayrıştırıcısı bu sürümde tamamlandı.
const EBAY_SELLER_SEARCH_MIN_EXTENSION_VERSION = "1.3.0"; // Eski sürüm "seller:..." değerini kelime diye arar.

export async function enqueueRequests(kind: RequestKind, market: string, values: string[], source = "radar", opts: EnqueueOptions = {}) {
  const clean = [...new Set(values.map((v) => cleanValue(kind, v)).filter((v): v is string => Boolean(v)))];
  const staleBefore = opts.freshAfter ?? new Date(Date.now() - FRESH_MS);
  let queued = 0;
  for (const part of chunk(clean, 200)) {
    const created = await prisma.scanRequest.createMany({
      data: part.map((value) => ({ kind, market, value, source })),
      skipDuplicates: true,
    });
    queued += created.count;
    // Eski / başarısız olanları tekrar sıraya al (createdAt yenilenir: bekleme süresi baştan sayılır)
    const reset = await prisma.scanRequest.updateMany({
      where: {
        kind,
        market,
        value: { in: part },
        OR: [
          { status: "failed" },
          { status: "done", doneAt: { lt: staleBefore } },
          ...(kind === "ebay_search" ? [{ status: "done", value: { startsWith: "seller:" }, doneAt: { lt: new Date(Date.now() - SELLER_FRESH_MS) } }] : []),
        ],
      },
      data: { status: "pending", attempts: 0, error: null, leasedBy: null, leasedUntil: null, createdAt: new Date() },
    });
    queued += reset.count;
    if (source === "sold_search" && kind === "ebay_sales") {
      await prisma.scanRequest.updateMany({ where: { kind, market, value: { in: part }, status: "pending", source: { not: "sold_search" } }, data: { source: "sold_search" } });
    } else if (URGENT_SOURCES.includes(source)) {
      await prisma.scanRequest.updateMany({
        where: {
          kind,
          market,
          value: { in: part },
          status: "pending",
          source: source === "order" ? { not: "order" } : { notIn: URGENT_SOURCES },
        },
        data: { source },
      });
    }
  }
  return { queued, total: clean.length };
}

export async function leaseRequests(agent: ScannerAgentRow, limit: number) {
  const kind = ROLE_KIND[agent.role];
  if (!kind) return [];
  const now = new Date();
  const where: Prisma.ScanRequestWhereInput = {
    market: agent.market,
    OR: [{ status: "pending" }, { status: "leased", leasedUntil: { lt: now } }],
  };
  const take = Math.min(Math.max(limit, 1), 20);
  // Ürün sayfası istekleri: önce sipariş doğrulaması, sonra ilan hazırlığı, sonra gerisi (her katta en eski önce)
  const kinds: RequestKind[] = kind === "ebay_sales" && versionAtLeast(agent.version, EBAY_SEARCH_MIN_EXTENSION_VERSION) ? ["ebay_search", "ebay_sales"] : [kind];
  type Tier = { kind: RequestKind; source?: Prisma.ScanRequestWhereInput["source"]; NOT?: Prisma.ScanRequestWhereInput };
  const sellerOk = versionAtLeast(agent.version, EBAY_SELLER_SEARCH_MIN_EXTENSION_VERSION);
  const tiers = kinds.flatMap((k): Tier[] =>
    k === "product" ? [{ kind: k, source: "order" }, { kind: k, source: "listing" }, { kind: k, source: { notIn: URGENT_SOURCES } }] :
    k === "ebay_sales" ? [{ kind: k, source: "sold_search" }, { kind: k, source: { not: "sold_search" } }] : [{ kind: k, ...(k === "ebay_search" && !sellerOk ? { NOT: { value: { startsWith: "seller:" } } } : {}) }]
  );
  const ids: string[] = [];
  for (const tier of tiers) {
    if (ids.length >= take) break;
    const rows = await prisma.scanRequest.findMany({
      where: { ...where, ...tier },
      orderBy: { createdAt: "asc" },
      take: take - ids.length,
      select: { id: true },
    });
    ids.push(...rows.map((r) => r.id));
  }
  if (!ids.length) return [];
  await prisma.scanRequest.updateMany({
    where: { id: { in: ids }, OR: where.OR },
    data: { status: "leased", leasedBy: agent.id, leasedUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 } },
  });
  const mine = await prisma.scanRequest.findMany({
    where: { id: { in: ids }, leasedBy: agent.id, status: "leased" },
    select: { id: true, kind: true, market: true, value: true },
  });
  return mine;
}

export interface RequestResultInput {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string | null;
}

/**
 * Ürün taraması sonucundan DEPO için Prime bilgisi (eklentiye güvenilmez, JSON doğrulanır).
 * Buy-box yoksa product.js Prime sinyallerini okuyamaz: prime=false orada "Prime değil" demek DEĞİL
 * → bilinmiyor (null). Sayfa yok/okunamadıysa da bilinmiyor.
 * Buy-box varken: oturumsuz Chrome Prime rozeti göstermez (prime=false yanlış-negatif; üretim verisi:
 * 749 taramanın 606'sı prime=false ama ships_from_amazon=true) → prime VEYA Amazon gönderiyorsa true.
 * Satıcı Amazon.com'un kendisiyse sayfa "gönderen"i ayrı yazmaz (ships_from_amazon=null) → o da true.
 * Bu kural YALNIZ depo sınıflandırması içindir; Product.isPrime (2 gün kargo sözü) genişletilmez.
 */
export function primeFromProductResult(result: unknown): boolean | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  if (r.page_ok === false || r.notFound === true) return null;
  if (r.buybox_present !== true) return null;
  if (r.prime === true || r.ships_from_amazon === true) return true;
  if (r.sold_by_amazon === true && r.ships_from_amazon !== false) return true;
  return r.prime === false ? false : null;
}

/** DepotProduct.isPrime güncellemesi; hata sonuç kaydını ASLA düşürmez. */
async function syncDepotPrime(market: string, asin: string, result: unknown) {
  const isPrime = primeFromProductResult(result);
  const deliveryDays = deliveryDaysFromResult(result, asin, new Date());
  const data: { isPrime?: boolean; deliveryDays?: number | null } = {};
  if (isPrime !== null) data.isPrime = isPrime;
  if (deliveryDays !== undefined) data.deliveryDays = deliveryDays;
  if (Object.keys(data).length === 0) return;
  try {
    await prisma.depotProduct.updateMany({ where: { asin, amazonMarket: market }, data });
  } catch (e) {
    console.warn("[scanner/requests] depo isPrime yazılamadı:", e instanceof Error ? e.message : e);
  }
}

export async function submitRequestResults(agent: ScannerAgentRow, results: RequestResultInput[]) {
  let done = 0;
  for (const r of results) {
    const row = await prisma.scanRequest.findFirst({ where: { id: r.id, leasedBy: agent.id, status: "leased" }, select: { attempts: true, kind: true, market: true, value: true } });
    if (!row) continue;
    let ok = r.ok;
    let result = r.result;
    let error = r.error;
    if (ok && row.kind === "ebay_sales") {
      // Şemaya uymayan satış sonucu kabul edilmez (başarısız sayılır); fazladan alanlar atılır
      const clean = sanitizeEbaySales(r.result);
      if (clean) result = clean;
      else {
        ok = false;
        error = "sonuç şeması geçersiz";
      }
    }
    if (ok && row.kind === "ebay_search") {
      const clean = sanitizeEbaySearch(r.result);
      if (clean) result = clean;
      else { ok = false; error = "sonuç şeması geçersiz"; }
    }
    if (ok) {
      await prisma.scanRequest.update({
        where: { id: r.id },
        data: { status: "done", result: (result ?? null) as Prisma.InputJsonValue, error: null, doneAt: new Date(), leasedBy: null, leasedUntil: null },
      });
      done++;
      if (row.kind === "product") await syncDepotPrime(row.market, row.value, result);
    } else {
      await prisma.scanRequest.update({
        where: { id: r.id },
        data: {
          status: row.attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          error: (error ?? "okunamadı").slice(0, 200),
          leasedBy: null,
          leasedUntil: null,
        },
      });
    }
  }
  await recordWork(agent.id, results.length, agent);
  return { done };
}

export async function getResults(kind: RequestKind, market: string, values: string[]) {
  const clean = [...new Set(values.slice(0, MAX_RESULT_VALUES).map((v) => cleanValue(kind, v)).filter((v): v is string => Boolean(v)))];
  const rows = await prisma.scanRequest.findMany({
    where: { kind, market, value: { in: clean } },
    select: { value: true, status: true, result: true, doneAt: true },
  });
  return rows;
}

export async function queueStats() {
  const rows = await prisma.scanRequest.groupBy({ by: ["kind", "market", "status"], _count: { _all: true } });
  return rows.map((r) => ({ kind: r.kind, market: r.market, status: r.status, count: r._count._all }));
}
