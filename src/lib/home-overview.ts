// Ana sayfadaki "Genel Bakış" kartının verisi. Her sorgu userId ile sınırlıdır.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DB_CHUNK } from "@/lib/batch";
import { isMarketplaceDisabled, resolveEbayMarketplace } from "@/lib/ebay-markets";
import { UNCOUNTED_LISTING_STATUSES, DROPPED_BEFORE_PUBLISH_WHERE } from "@/lib/ebay/upload-plan";
import { convertCurrency } from "@/lib/exchange-rate";
import { marketCurrency, orderCost } from "@/lib/orders/order-cost";
import type { HomeOverview, OverviewLimit, OverviewPeriod, OverviewSales } from "@/lib/home-overview-types";

const DEAD_ORDER = ["cancelled", "refunded"];
const DAY_MS = 86_400_000;

const accountSelect = { id: true, marketplace: true, isActive: true, needsReauth: true, shieldMode: true, sellingLimitQty: true, sellingLimitAmount: true, sellingLimitCurrency: true, sellingLimitQtyLeft: true, sellingLimitAmountLeft: true } satisfies Prisma.EbayAccountSelect;
// Alıcı adresi/kimliği (shipTo*, buyer*) bilerek seçilmez
const orderSelect = { id: true, soldPrice: true, netProfit: true, amazonPaidTotal: true, amazonPriceAtSale: true, sourceCostUsd: true, markupUsd: true, placedBy: true, autoOrderStatus: true, orderChargePaidAt: true, listing: { select: { ebaySite: true, product: { select: { amazonMarket: true } } } } } satisfies Prisma.OrderSelect;

type AccountRow = Prisma.EbayAccountGetPayload<{ select: typeof accountSelect }>;

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (part: number, whole: number) => (whole ? round2((part / whole) * 100) : null);

export function periodRange(period: OverviewPeriod, now: Date): { gte: Date; lt: Date } {
  if (period === "90d") return { gte: new Date(now.getTime() - 90 * DAY_MS), lt: now };
  const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === "month") return { gte: thisMonth, lt: now };
  return { gte: new Date(now.getFullYear(), now.getMonth() - 1, 1), lt: thisMonth };
}

/** Kur, çift başına bir kez okunur. */
function rateLoader() {
  const cache = new Map<string, Promise<number>>();
  return (from: string, to: string) => {
    const key = `${from}>${to}`;
    let rate = cache.get(key);
    if (!rate) cache.set(key, (rate = convertCurrency(1, from, to)));
    return rate;
  };
}
type Rate = ReturnType<typeof rateLoader>;

async function loadLimits(userId: string, accounts: AccountRow[], rate: Rate): Promise<OverviewLimit[]> {
  const rows = accounts.flatMap((a) =>
    a.isActive && !isMarketplaceDisabled(a.marketplace) && a.sellingLimitQty !== null && a.sellingLimitAmount !== null
      ? [{ ...a, qtyLimit: a.sellingLimitQty, amountLimit: a.sellingLimitAmount }]
      : []
  );
  // Toplama DB'de: bir mağazada binlerce ilan olabilir
  const sums = rows.length
    ? await prisma.$queryRaw<{ id: string; qty: number; amount: number }[]>(Prisma.sql`
        SELECT "ebayAccountId" AS id,
               COALESCE(SUM("currentQty"), 0)::float8 AS qty,
               COALESCE(SUM("currentPrice" * "currentQty"), 0)::float8 AS amount
        FROM "Listing"
        WHERE "userId" = ${userId}
          AND "ebayAccountId" IN (${Prisma.join(rows.map((a) => a.id))})
          AND "status" NOT IN (${Prisma.join([...UNCOUNTED_LISTING_STATUSES])})
        GROUP BY "ebayAccountId"`)
    : [];
  const sumById = new Map(sums.map((s) => [s.id, s]));

  const groups = new Map<string, OverviewLimit>();
  for (const a of rows) {
    const marketplaceCurrency = resolveEbayMarketplace(a.marketplace).currency;
    const currency = a.sellingLimitCurrency ?? marketplaceCurrency;
    const g = groups.get(currency) ?? { currency, qtyUsed: 0, qtyLimit: 0, amountUsed: 0, amountLimit: 0, exact: true };
    g.qtyLimit += a.qtyLimit;
    g.amountLimit += a.amountLimit;
    const s = sumById.get(a.id);
    // İlan fiyatı mağaza pazarının parasında; limit başka para biriminde olabilir
    const listedAmount = s?.amount ? s.amount * (await rate(marketplaceCurrency, currency)) : 0;
    // eBay'in sayısı günde bir okunur; gün içinde açılanlar kendi toplamımızda görünür → büyük olan
    g.qtyUsed += Math.max(s?.qty ?? 0, a.sellingLimitQtyLeft === null ? 0 : a.qtyLimit - a.sellingLimitQtyLeft);
    g.amountUsed += Math.max(listedAmount, a.sellingLimitAmountLeft === null ? 0 : a.amountLimit - a.sellingLimitAmountLeft);
    if (a.sellingLimitQtyLeft === null || a.sellingLimitAmountLeft === null) g.exact = false;
    groups.set(currency, g);
  }
  return [...groups.values()].map((g) => ({ ...g, amountUsed: round2(g.amountUsed), amountLimit: round2(g.amountLimit) }));
}

async function loadSales(userId: string, range: { gte: Date; lt: Date }, rate: Rate): Promise<OverviewSales[]> {
  const groups = new Map<string, OverviewSales & { knownRevenue: number }>();
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.order.findMany({
      where: { userId, createdAt: range, fulfillmentStatus: { notIn: DEAD_ORDER } },
      select: orderSelect,
      orderBy: { id: "asc" },
      take: DB_CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const o of page) {
      const { ebaySite, product } = o.listing;
      const currency = resolveEbayMarketplace(ebaySite).currency;
      const g = groups.get(currency) ?? { currency, orders: 0, revenue: 0, cost: 0, fees: 0, profit: 0, unknown: 0, knownRevenue: 0 };
      groups.set(currency, g);
      g.orders += 1;
      g.revenue += o.soldPrice ?? 0;
      const cost = orderCost(o, marketCurrency(product.amazonMarket, ebaySite));
      // Kur okunamazsa sipariş "maliyeti belli değil" sayılır; kart düşmez
      const costRate = cost ? await rate(cost.currency, currency).catch(() => null) : null;
      if (o.soldPrice === null || o.netProfit === null || !cost || costRate === null) {
        g.unknown += 1;
        continue;
      }
      g.knownRevenue += o.soldPrice;
      g.cost += cost.value * costRate;
      g.profit += o.netProfit;
    }
    if (page.length < DB_CHUNK) break;
    cursor = page[page.length - 1].id;
  }
  return [...groups.values()]
    .map(({ knownRevenue, ...g }) => {
      const cost = round2(g.cost);
      const profit = round2(g.profit);
      // Kesinti yuvarlanmış değerlerden: ciro − maliyet − kesinti = kâr kuruşu kuruşuna tutar
      return { ...g, revenue: round2(g.revenue), cost, profit, fees: round2(round2(knownRevenue) - cost - profit) };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export async function loadHomeOverview(userId: string, period: OverviewPeriod, now = new Date()): Promise<HomeOverview> {
  const range = periodRange(period, now);
  const rate = rateLoader();
  // Yükleyicinin gün tanımı (dashboard-home.ts): UTC gece yarısı
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);

  const [accounts, user] = await Promise.all([
    prisma.ebayAccount.findMany({ where: { userId }, select: accountSelect, take: 200 }),
    prisma.user.findUnique({ where: { id: userId }, select: { autoUploadEnabled: true, botAutoOrder: true, creditBalanceUsd: true } }),
  ]);

  // Bot siparişi: bot açıksa hepsi, kapalıysa yalnız botun/Kaptan'ın daha önce aldığı
  const botOnly: Prisma.OrderWhereInput[] = user?.botAutoOrder ? [] : [{ OR: [{ botClaimedAt: { not: null } }, { placedBy: { in: ["bot", "operator"] } }] }];
  const [limits, sales, traffic, active, uploadedToday, waiting, placed] = await Promise.all([
    loadLimits(userId, accounts, rate),
    loadSales(userId, range, rate),
    prisma.listing.aggregate({ where: { userId, status: "active", trafficAt: { not: null } }, _sum: { impressions30d: true, views30d: true, sales30d: true }, _count: { _all: true } }),
    prisma.listing.count({ where: { userId, status: "active" } }),
    prisma.listing.count({ where: { userId, createdAt: { gte: day }, status: { not: "pending_approval" }, NOT: DROPPED_BEFORE_PUBLISH_WHERE } }),
    // Bekleyen = sırada (durum boş), bakiye bekleyen (no_balance), Kaptan'ın verdiği (operator_placing), botun verdiği (bot_placing).
    // Botun veremedikleri (failed/escalated/no_price) ve bot_check sayılmaz.
    prisma.order.count({
      where: {
        userId,
        amazonOrderId: null,
        trackingNumber: null,
        fulfillmentStatus: { notIn: DEAD_ORDER },
        AND: [
          {
            OR: [
              { managedStatus: "awaiting_admin", OR: [{ autoOrderStatus: null }, { autoOrderStatus: { in: ["no_balance", "operator_placing"] } }] },
              { managedStatus: "bot_placing" },
            ],
          },
          ...botOnly,
        ],
      },
    }),
    // Verilen = dönemde botun ya da Kaptan'ın verdiği; harcanan = Amazon tutarı + hizmet bedeli (USD)
    prisma.order.aggregate({
      where: { userId, autoOrderedAt: range, autoOrderStatus: "placed", placedBy: { in: ["bot", "operator"] } },
      _count: { _all: true },
      _sum: { sourceCostUsd: true, markupUsd: true },
    }),
  ]);

  const impressions = traffic._sum.impressions30d ?? 0;
  const views = traffic._sum.views30d ?? 0;
  const uploading = user?.autoUploadEnabled
    ? accounts.filter((a) => a.isActive && !a.needsReauth && !isMarketplaceDisabled(a.marketplace) && a.shieldMode !== "paused")
    : [];

  return {
    period,
    storeCount: accounts.length,
    limits,
    sales,
    traffic: traffic._count._all
      ? { impressions, views, ctrPct: pct(views, impressions), conversionPct: pct(traffic._sum.sales30d ?? 0, views) }
      : null,
    listings: { active, uploadedToday, automationOn: uploading.length },
    autoOrder: {
      enabled: user?.botAutoOrder ?? false,
      balanceUsd: user?.creditBalanceUsd ?? 0,
      waiting,
      placed: placed._count._all,
      spentUsd: round2((placed._sum.sourceCostUsd ?? 0) + (placed._sum.markupUsd ?? 0)),
    },
  };
}
