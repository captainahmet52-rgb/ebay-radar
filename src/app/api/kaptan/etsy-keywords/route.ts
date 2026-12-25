// GET/POST /api/kaptan/etsy-keywords — eRank kelime deposu: durum, kuyruk, sayfalı liste; elle kelime ekleme.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";
import { findCatalogCategory } from "@/lib/etsy-catalog";
import { cleanKeyword, utcDay } from "@/lib/etsy/erank-core";
import { ONLINE_MS } from "@/lib/scanner/agents";

const PAGE_SIZE = 50;
const MAX_ADD = 200;

export const GET = requireKaptan(async (req) => {
  const sp = req.nextUrl.searchParams;
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(sp.get("page")) || 1)));
  const q = sp.get("q")?.trim().slice(0, 80);
  const category = sp.get("category")?.slice(0, 60);
  const where = {
    ...(q ? { keyword: { contains: q.toLowerCase() } } : {}),
    ...(category ? { category } : {}),
    ...(sp.get("good") ? { good: true } : {}),
  };
  const [items, total, queue, agents] = await Promise.all([
    prisma.etsyKeyword.findMany({ where, orderBy: [{ avgSearches: { sort: "desc", nulls: "last" } }, { keyword: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.etsyKeyword.count({ where }),
    prisma.etsyKeywordQuery.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.scannerAgent.findMany({ where: { role: "erank" }, orderBy: { name: "asc" }, take: 20 }),
  ]);
  const now = new Date();
  return NextResponse.json({
    items,
    total,
    page,
    pageSize: PAGE_SIZE,
    queue: Object.fromEntries(queue.map((g) => [g.status, g._count._all])),
    agents: agents.map((a) => {
      const today = a.countDay === utcDay(now);
      return {
        id: a.id,
        name: a.name,
        status: a.status,
        online: Boolean(a.lastSeenAt && now.getTime() - a.lastSeenAt.getTime() < ONLINE_MS),
        searches: today ? a.todayCount : 0,
        quotaUsed: today ? a.quotaUsed : null,
        quotaLimit: a.quotaLimit,
        lastError: a.lastError,
      };
    }),
  });
});

const AddBody = z.object({ keywords: z.string().max(20_000), category: z.string().max(60).optional(), subCategory: z.string().max(80).optional() });

export const POST = requireKaptan(async (req) => {
  const parsed = AddBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { category, subCategory } = parsed.data;
  if ((category || subCategory) && !findCatalogCategory(category ?? "")?.subCategories.includes(subCategory ?? "")) {
    return NextResponse.json({ error: "Kategori ve ürün türünü birlikte seç" }, { status: 400 });
  }
  const words = [...new Set(parsed.data.keywords.split(/[\n,;]+/).flatMap((w) => cleanKeyword(w) ?? []))].slice(0, MAX_ADD);
  if (!words.length) return NextResponse.json({ error: "Kelime bulunamadı" }, { status: 400 });
  const extra = category ? { category, subCategory } : {};
  for (const part of chunk(words, DB_CHUNK)) {
    await prisma.etsyKeywordQuery.createMany({ data: part.map((keyword) => ({ keyword, ...extra })), skipDuplicates: true });
    // Daha önce aranmış olanlar da yeniden sıraya (o an aranmakta olan hariç)
    await prisma.etsyKeywordQuery.updateMany({ where: { keyword: { in: part }, status: { not: "leased" } }, data: { status: "pending", attempts: 0, source: "manual", ...extra } });
  }
  return NextResponse.json({ ok: true, added: words.length });
});
