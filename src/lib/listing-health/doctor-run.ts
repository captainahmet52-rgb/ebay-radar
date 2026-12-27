// İlan Doktoru — mağaza başına günlük tedavi turu (DB + eBay + AI).
// Karar mantığı saftır (doctor.ts); burası yalnız veriyi çeker, kotaya bakar, tedaviyi uygular.
//
// Ölçek: ilanlar cursor ile 1000'lik sayfalar; ağır iş (AI/eBay) yalnız günlük kotalar kadar.
// Rotasyon adayları bellekte "en eski K" ile sınırlı tutulur.

import { prisma } from "@/lib/prisma";
import { updateListingQueue } from "@/lib/queues";
import { convertSourceToEbayCurrency } from "@/lib/repricer";
import { AD_FEE_SELECT, resolveExtraCosts, withAdFee } from "@/lib/cross-market";
import { ensureAmazonDetails } from "@/lib/amazon-details";
import { checkVero } from "@/lib/ebay/vero";
import { finishListing } from "@/lib/ebay/listing-finish";
import { getAspectsForCategory } from "@/lib/ebay/taxonomy";
import { generateEbayCopy, isEbayCopyConfigured, languageFor } from "@/lib/ebay/listing-copy";
import { fetchOfferCategoryId, reviseInventoryCopy, reviseLegacyTitle } from "@/lib/listing-health/title-revise";
import {
  DOCTOR_COOLDOWN_DAYS,
  DOCTOR_MIN_AGE_DAYS,
  MAX_TREATMENT_ROUNDS,
  diagnose,
  planPriceNudge,
  remainingQuota,
  sanitizeTitle,
  type DoctorDecision,
} from "@/lib/listing-health/doctor";
import { keepOldest, type RotationCandidate } from "@/lib/listing-health/rotation";

const PAGE_SIZE = 1000;
const DAY_MS = 24 * 3600 * 1000;
/** Rotasyon için bellekte tutulacak aday sayısı = günlük hedef × bu çarpan (izleyici/hata payı). */
const CANDIDATE_MULTIPLIER = 4;
const MIN_CANDIDATE_POOL = 20;

/** Tüm mağazalar arası günlük AI bütçesi — job başında doldurulur, tüketildikçe azalır. */
export interface AiBudget {
  globalSeoToday: number;
  globalCap: number;
}

export interface DoctorAccount {
  id: string;
  marketplace: string;
  rotationPerDay: number;
  rotationMinAgeDays: number;
}

export interface DoctorSummary {
  scanned: number;
  seo: number;
  price: number;
  blocked: number;
  failed: number;
  waitingForQuota: number;
  candidates: RotationCandidate[];
}

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

interface ScanRow {
  id: string;
  createdAt: Date;
  impressions30d: number | null;
  views30d: number | null;
  sales30d: number | null;
  ctrPct: number | null;
  watchCount: number | null;
  doctorRound: number;
  doctorAt: Date | null;
  isLegacy: boolean;
  variationGroupId: string | null;
}

async function writeTreatment(
  listingId: string,
  action: string,
  now: Date,
  round: number
): Promise<void> {
  await prisma.listing.update({
    where: { id: listingId },
    data: { doctorAction: action, doctorAt: now, doctorRound: round },
  });
}

/** Tedavi başarısız/atlandı → 7 gün soğuma (tur sayısı artmaz → tekrar denenebilir). */
async function markCooldown(listingId: string, now: Date): Promise<void> {
  await prisma.listing.update({ where: { id: listingId }, data: { doctorAt: now } });
}

// ─── Fiyat dürtmesi ────────────────────────────────────────────────────────────

type NudgeOutcome = "done" | "blocked" | "failed";

async function applyPriceNudge(accountMarketplace: string, row: ScanRow, now: Date): Promise<NudgeOutcome> {
  const l = await prisma.listing.findUnique({
    where: { id: row.id },
    select: {
      id: true,
      userId: true,
      ebayAccountId: true,
      currentPrice: true,
      currentQty: true,
      ebaySite: true,
      ebayListingId: true,
      marginPct: true,
      ebayAccount: { select: AD_FEE_SELECT },
      user: {
        select: { ebayIntlFeePct: true, ebayFxFeePct: true, crossExtraPct: true, crossExtraFixed: true, uploadMinProfitAmount: true },
      },
      product: {
        select: { amazonPrice: true, amazonMarket: true, ebayFeeRate: true, floorPrice: true },
      },
    },
  });
  if (!l || l.currentPrice === null || !l.product?.amazonPrice || !l.ebayListingId) return "blocked";

  try {
    const site = l.ebaySite ?? accountMarketplace;
    // Repricer ile AYNI oran: yoksa kaydedilen marj ile fiyat tutmaz
    const extras = withAdFee(resolveExtraCosts(l.user, l.product.amazonMarket, site), l.ebayAccount);
    const cost = await convertSourceToEbayCurrency(
      l.product.amazonPrice + extras.extraSourceFixed,
      l.product.amazonMarket ?? "US",
      site
    );
    const plan = planPriceNudge({
      currentPrice: l.currentPrice,
      floorPrice: l.product.floorPrice,
      costInEbayCurrency: cost,
      commission: l.product.ebayFeeRate,
      ebaySite: site,
      extraRate: extras.extraRate,
      minProfit: l.user?.uploadMinProfitAmount ?? 0,
    });
    if (!plan.ok) return "blocked";

    // Önce marjı yaz: repricer bir sonraki taramada fiyatı geri YÜKSELTMESİN (listing marjı ürünü ezer).
    await prisma.listing.update({
      where: { id: l.id },
      data: {
        marginPct: plan.newMarginPct,
        doctorAction: "price_nudge",
        doctorAt: now,
        doctorRound: row.doctorRound + 1,
      },
    });
    // update-listing worker hem eBay'e yazar hem currentPrice'ı günceller (Inventory + legacy)
    await updateListingQueue.add(
      "update-listing",
      { listingId: l.id, price: plan.newPrice, qty: l.currentQty },
      { jobId: `doctor-price-${l.id}-${startOfUtcDay(now).toISOString().slice(0, 10)}` }
    );
    await prisma.listingEvent.create({
      data: {
        userId: l.userId,
        ebayAccountId: l.ebayAccountId,
        listingId: l.id,
        type: "doctor_price",
        oldValue: l.currentPrice,
        newValue: plan.newPrice,
        detail: `İlan Doktoru: %3 indirim (net marj %${plan.newMarginPct})`,
      },
    });
    return "done";
  } catch (err) {
    console.error("[listing-doctor] fiyat dürtmesi hatası:", err instanceof Error ? err.message : err);
    return "failed";
  }
}

// ─── SEO (başlık + özellik) ────────────────────────────────────────────────────

type SeoOutcome = "done" | "skipped" | "failed";

async function applySeoTitle(account: DoctorAccount, row: ScanRow, now: Date): Promise<SeoOutcome> {
  const l = await prisma.listing.findUnique({
    where: { id: row.id },
    select: {
      id: true,
      userId: true,
      productId: true,
      ebaySku: true,
      ebayOfferId: true,
      ebayListingId: true,
      impressions30d: true,
      product: { select: { asin: true, title: true } },
    },
  });
  if (!l?.ebayListingId || !l.product) return "skipped";
  if (!isEbayCopyConfigured()) return "skipped";

  try {
    const found = await ensureAmazonDetails(l.productId);
    const details = found === "pending" ? null : found; // eklenti henüz bakmadı → zayıf içerikle devam
    const brand = details?.brand ?? null;
    const sourceTitle = l.product.title ?? `Item ${l.product.asin}`;
    const veroIn = await checkVero({ brand, title: sourceTitle }, l.userId);
    if (veroIn.blocked) return "skipped"; // VeRO riskli ürüne dokunma

    const sku = l.ebaySku ?? `EBAY-${l.product.asin}`;
    let categoryId: string | null = null;
    if (!row.isLegacy && l.ebayOfferId) categoryId = await fetchOfferCategoryId(account.id, l.ebayOfferId);
    const aspects = categoryId ? await getAspectsForCategory(categoryId, account.marketplace).catch(() => []) : [];

    const copy = await generateEbayCopy({
      amazonTitle: sourceTitle,
      details,
      aspects,
      language: languageFor(account.marketplace),
    });
    const cleanTitle = sanitizeTitle(copy.title);
    if (!cleanTitle) return "failed";
    const veroOut = await checkVero({ brand, title: cleanTitle }, l.userId);
    if (veroOut.blocked) return "skipped";
    const style = await prisma.user.findUnique({
      where: { id: l.userId },
      select: { ebayStripBrand: true, ebayPhotosInDescription: true },
    });
    const next = { title: cleanTitle, description: copy.description, aspects: copy.aspects };
    const { title } = finishListing(next, brand, [], style);

    let oldTitle: string | null = null;
    if (row.isLegacy) {
      await reviseLegacyTitle(account.id, account.marketplace, l.ebayListingId, title);
    } else {
      // Ayarlar kapalıyken çağrı eskisiyle aynı
      const styled = style?.ebayStripBrand || style?.ebayPhotosInDescription;
      oldTitle = styled
        ? await reviseInventoryCopy(account.id, sku, next, (c, images) => finishListing(c, brand, images, style))
        : await reviseInventoryCopy(account.id, sku, next);
    }

    await writeTreatment(l.id, "seo_title", now, row.doctorRound + 1);
    await prisma.listingEvent.create({
      data: {
        userId: l.userId,
        ebayAccountId: account.id,
        listingId: l.id,
        productId: l.productId,
        type: "doctor_seo",
        // oldValue = tedavi anındaki 30 günlük gösterim → "iyileşti mi" ölçümünün başlangıcı
        oldValue: l.impressions30d,
        detail: `Başlık yenilendi: "${(oldTitle ?? "—").slice(0, 100)}" → "${title}"`.slice(0, 400),
      },
    });
    return "done";
  } catch (err) {
    console.error("[listing-doctor] SEO tedavisi hatası:", err instanceof Error ? err.message : err);
    return "failed";
  }
}

// ─── Ana tur ───────────────────────────────────────────────────────────────────

export async function runDoctor(
  account: DoctorAccount,
  budget: AiBudget,
  now: Date = new Date()
): Promise<DoctorSummary> {
  const summary: DoctorSummary = {
    scanned: 0, seo: 0, price: 0, blocked: 0, failed: 0, waitingForQuota: 0, candidates: [],
  };

  const dayStart = startOfUtcDay(now);
  const [storeSeoToday, storePriceToday] = await Promise.all([
    prisma.listingEvent.count({ where: { ebayAccountId: account.id, type: "doctor_seo", createdAt: { gte: dayStart } } }),
    prisma.listingEvent.count({ where: { ebayAccountId: account.id, type: "doctor_price", createdAt: { gte: dayStart } } }),
  ]);
  const left = remainingQuota({
    storeSeoToday,
    storePriceToday,
    globalSeoToday: budget.globalSeoToday,
    globalCap: budget.globalCap,
  });
  let seoLeft = left.seo;
  let priceLeft = left.price;

  const poolSize = Math.max(MIN_CANDIDATE_POOL, account.rotationPerDay * CANDIDATE_MULTIPLIER);
  const ageCut = new Date(now.getTime() - DOCTOR_MIN_AGE_DAYS * DAY_MS);
  const cooldownCut = new Date(now.getTime() - DOCTOR_COOLDOWN_DAYS * DAY_MS);
  let cursor: string | undefined;

  for (;;) {
    const page: ScanRow[] = await prisma.listing.findMany({
      where: {
        ebayAccountId: account.id,
        status: "active", // pending_approval / ended / paused'a dokunulmaz
        ebayListingId: { not: null },
        trafficAt: { not: null },
        sales30d: 0,
        createdAt: { lte: ageCut },
        OR: [{ doctorAt: null }, { doctorAt: { lt: cooldownCut } }],
      },
      select: {
        id: true, createdAt: true, impressions30d: true, views30d: true, sales30d: true, ctrPct: true,
        watchCount: true, doctorRound: true, doctorAt: true, isLegacy: true, variationGroupId: true,
      },
      orderBy: { id: "asc" },
      take: PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) break;
    cursor = page[page.length - 1].id;

    for (const row of page) {
      summary.scanned++;
      const baseInput = {
        ageDays: (now.getTime() - row.createdAt.getTime()) / DAY_MS,
        impressions30d: row.impressions30d,
        views30d: row.views30d,
        sales30d: row.sales30d,
        ctrPct: row.ctrPct,
        watchCount: row.watchCount,
        doctorRound: row.doctorRound,
        lastDoctorAt: row.doctorAt,
        now,
        rotationMinAgeDays: account.rotationMinAgeDays,
      };
      let decision: DoctorDecision = diagnose(baseInput);
      // Varyasyon üyesinde başlık değiştirilemez (grup ilanı); rotasyona da girmez.
      if (decision === "seo_title" && row.variationGroupId) {
        decision = diagnose({ ...baseInput, doctorRound: Math.max(row.doctorRound, 1) });
      }

      if (decision === "seo_title") {
        if (seoLeft <= 0 || budget.globalSeoToday >= budget.globalCap) { summary.waitingForQuota++; continue; }
        seoLeft--;
        budget.globalSeoToday++; // AI maliyeti denemeyle harcanır
        const out = await applySeoTitle(account, row, now);
        if (out === "done") summary.seo++;
        else {
          summary.failed++;
          await markCooldown(row.id, now);
        }
      } else if (decision === "price_nudge") {
        if (priceLeft <= 0) { summary.waitingForQuota++; continue; }
        const out = await applyPriceNudge(account.marketplace, row, now);
        if (out === "done") {
          summary.price++;
          priceLeft--;
        } else if (out === "failed") {
          summary.failed++;
          await markCooldown(row.id, now);
        } else {
          // Taban/marj nedeniyle tedavi yok → "none" olarak işaretle, rotasyon yoluna geç
          summary.blocked++;
          await writeTreatment(row.id, "none", now, MAX_TREATMENT_ROUNDS);
          const next = diagnose({ ...baseInput, doctorRound: MAX_TREATMENT_ROUNDS, lastDoctorAt: null });
          if (next === "rotate_candidate" && !row.isLegacy && !row.variationGroupId) {
            summary.candidates = keepOldest(summary.candidates, [{ id: row.id, createdAt: row.createdAt }], poolSize);
          }
        }
      } else if (decision === "rotate_candidate") {
        // Legacy (kullanıcının kendi eski ilanı) ve varyasyon üyeleri rotasyona girmez
        if (!row.isLegacy && !row.variationGroupId) {
          summary.candidates = keepOldest(summary.candidates, [{ id: row.id, createdAt: row.createdAt }], poolSize);
        }
      }
    }
    if (page.length < PAGE_SIZE) break;
  }
  return summary;
}
