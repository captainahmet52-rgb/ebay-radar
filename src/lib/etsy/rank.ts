// Etsy indirim takip: "Etsy Arayıcı" eklentisine görev verir, okuduğu sıra / indirim / mağaza bilgisini kaydeder.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authenticateScanner, recordWork, reportCaptcha, type ScannerAgentRow } from "@/lib/scanner/agents";

const LEASE_MS = 60 * 60_000;
/** Her turda tek ürün, sonra 1-4 saat bekleme (dakika). */
const ROUND_WAIT = { min: 60, max: 240 };
export const MAX_KEYWORDS = 10;

export const cleanKeywords = (list: string[]) =>
  [...new Set(list.map((k) => k.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 80)).filter(Boolean))].slice(0, MAX_KEYWORDS);

/** Başlığın ilk 3 ve ilk 5 kelimesi. */
export function titleKeywords(title: string): string[] {
  const words = title.replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean);
  return cleanKeywords([words.slice(0, 3).join(" "), words.slice(0, 5).join(" ")]);
}

/** Eklenti 401/403 görünce bağlantısını siler; bu yüzden veritabanı hatası burada yakalanmaz (500 döner). */
export function withRankAgent(handler: (req: NextRequest, agent: ScannerAgentRow) => Promise<NextResponse>) {
  return async (req: NextRequest) => {
    const agent = await authenticateScanner(req);
    if (!agent) return NextResponse.json({ error: "Eklenti tanınmıyor ya da kapatılmış" }, { status: 401 });
    if (agent.role !== "etsy_rank") return NextResponse.json({ error: "Bu anahtar Etsy indirim takip eklentisine ait değil" }, { status: 403 });
    return handler(req, agent);
  };
}

export async function nextTasks(agent: ScannerAgentRow, now = new Date()) {
  const none = { tasks: [], wait: ROUND_WAIT };
  if (agent.status !== "active") return none;
  // Kendi elindeki kira da sayılır: "Bağlantıyı test et" ya da yarım kalan tur ürünü kilitlemesin
  const free = { active: true, OR: [{ leasedUntil: null }, { leasedUntil: { lt: now } }, { leasedBy: agent.id }] };
  const candidates = await prisma.etsyRankTarget.findMany({
    where: { ...free, keywords: { isEmpty: false } },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: 5,
  });
  for (const t of candidates) {
    const r = await prisma.etsyRankTarget.updateMany({ where: { id: t.id, ...free }, data: { leasedBy: agent.id, leasedUntil: new Date(now.getTime() + LEASE_MS) } });
    if (r.count !== 1) continue;
    const keyword = t.keywords[t.nextKeyword % t.keywords.length];
    return { tasks: [{ id: t.id, keyword, productUrl: `https://www.etsy.com/listing/${t.listingId}` }], wait: ROUND_WAIT };
  }
  return none;
}

// Okunamayan ya da beklenmeyen değer null olur; 0 / false yazılmaz
const int = z.number().finite().min(0).max(2_000_000_000).transform(Math.round).nullish().catch(null);
const text = (max: number) => z.string().transform((s) => s.trim().slice(0, max)).nullish().catch(null);
export const ResultBody = z.object({
  taskId: z.string().min(1).max(40),
  keyword: z.string().min(1).max(200),
  status: z.enum(["found", "ad_only", "not_found", "failed"]),
  error: text(200),
  checkedAt: z.string().datetime().nullish().catch(null),
  rank: int,
  page: int,
  adPosition: int,
  scannedItems: int,
  saleChecked: z.boolean().nullish().catch(null),
  saleActive: z.boolean().nullish().catch(null),
  saleDiscountPercent: int,
  saleHoursLeft: z.number().finite().min(0).max(100_000).nullish().catch(null),
  cartCount: int,
  shopName: text(60),
  shopSales: int,
  shopListings: z
    .array(z.object({ listingId: z.string().regex(/^\d{1,20}$/), title: z.string().max(400) }))
    .max(80)
    .nullish()
    .catch(null),
});
export type RankResult = z.infer<typeof ResultBody>;

/** Mağazaya ilk girişte ilk sayfadaki ürünler takibe eklenir; sonraki girişlerde eklenmez. */
async function addShopListings(shopName: string, listings: NonNullable<RankResult["shopListings"]>) {
  if (await prisma.etsyRankTarget.findFirst({ where: { shopName }, select: { id: true } })) return;
  const data = listings.map((l) => ({ listingId: l.listingId, title: l.title || null, shopName, keywords: titleKeywords(l.title) }));
  if (data.length) await prisma.etsyRankTarget.createMany({ data, skipDuplicates: true });
}

export async function saveRankResult(agent: ScannerAgentRow, r: RankResult, now = new Date()) {
  const target = await prisma.etsyRankTarget.findUnique({ where: { id: r.taskId } });
  // Ürün panelden silinmiş: eklenti sonsuza dek yeniden göndermesin
  if (!target) return { ok: true, ignored: true };

  const sent = r.checkedAt ? new Date(r.checkedAt) : now;
  const checkedAt = sent > now ? now : sent;
  // Eklenti cevabı alamazsa aynı sonucu yeniden yollar
  if (await prisma.etsyRankCheck.findFirst({ where: { targetId: target.id, keyword: r.keyword, checkedAt }, select: { id: true } })) return { ok: true };

  if (r.shopName && r.shopListings) await addShopListings(r.shopName, r.shopListings);

  const captcha = r.error?.startsWith("captcha_") ?? false;
  const used = target.keywords.indexOf(r.keyword);
  // Elle eklenen ürünün adı ancak mağaza sayfasındaki listeden öğrenilir
  const title = r.shopListings?.find((l) => l.listingId === target.listingId)?.title;
  await prisma.$transaction([
    prisma.etsyRankCheck.create({
      data: {
        targetId: target.id,
        keyword: r.keyword,
        status: r.status,
        rank: r.rank ?? null,
        page: r.page ?? null,
        adPosition: r.adPosition ?? null,
        scannedItems: r.scannedItems ?? null,
        saleActive: r.saleChecked ? r.saleActive ?? null : null,
        salePercent: r.saleDiscountPercent ?? null,
        saleHoursLeft: r.saleHoursLeft ?? null,
        cartCount: r.cartCount ?? null,
        shopSales: r.shopSales ?? null,
        error: r.error ?? null,
        checkedAt,
      },
    }),
    prisma.etsyRankTarget.update({
      where: { id: target.id },
      data: {
        ...(target.leasedBy === agent.id ? { leasedBy: null, leasedUntil: null } : {}),
        ...(r.shopName ? { shopName: r.shopName } : {}),
        ...(title ? { title } : {}),
        // Doğrulama çıktıysa ürün aranmamış sayılır: sırasını ve kelimesini korur
        ...(!captcha && used >= 0 ? { nextKeyword: (used + 1) % target.keywords.length } : {}),
        ...(!captcha && (!target.lastCheckedAt || checkedAt > target.lastCheckedAt) ? { lastCheckedAt: checkedAt } : {}),
      },
    }),
  ]);

  if (captcha) await reportCaptcha(agent);
  else await recordWork(agent.id, 1, agent);
  if (r.status === "failed" && r.error) await prisma.scannerAgent.update({ where: { id: agent.id }, data: { lastError: r.error } });
  return { ok: true };
}
