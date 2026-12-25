// /api/kaptan/etsy-rank — Etsy indirim takip paneli: ürün listesi + arayıcılar, ürün ekleme / düzenleme / silme, "Şimdi çalıştır".
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { cleanKeywords } from "@/lib/etsy/rank";
import { prisma } from "@/lib/prisma";
import { ONLINE_MS } from "@/lib/scanner/agents";

const PAGE_SIZE = 50;
const MAX_ADD = 200;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export const GET = requireKaptan(async (req) => {
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get("page")) || 1)));
  const [items, total, agents] = await Promise.all([
    prisma.etsyRankTarget.findMany({
      orderBy: [{ lastCheckedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { checks: { orderBy: { checkedAt: "desc" }, take: 1 } },
    }),
    prisma.etsyRankTarget.count(),
    prisma.scannerAgent.findMany({ where: { role: "etsy_rank" }, orderBy: { name: "asc" }, take: 50 }),
  ]);
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  return NextResponse.json({
    items: items.map(({ checks, ...t }) => ({ id: t.id, listingId: t.listingId, title: t.title, shopName: t.shopName, keywords: t.keywords, active: t.active, last: checks[0] ?? null })),
    total,
    pageSize: PAGE_SIZE,
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      status: a.status,
      online: Boolean(a.lastSeenAt && now - a.lastSeenAt.getTime() < ONLINE_MS),
      lastSeenAt: a.lastSeenAt,
      nextRunAt: a.nextRunAt,
      runRequested: a.runRequestedAt !== null,
      today: a.countDay === today ? a.todayCount : 0,
      lastError: a.lastError,
      note: a.note,
    })),
  });
});

const words = z.string().max(2000).transform((s) => cleanKeywords(s.split(/[\n,;]+/)));
const PostBody = z.union([z.object({ runAgentId: z.string().min(1).max(40) }), z.object({ links: z.string().max(40_000), keywords: words })]);

export const POST = requireKaptan(async (req) => {
  const parsed = PostBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("Geçersiz istek");
  const body = parsed.data;
  if ("runAgentId" in body) {
    const r = await prisma.scannerAgent.updateMany({ where: { id: body.runAgentId, role: "etsy_rank", status: "active" }, data: { runRequestedAt: new Date() } });
    return r.count ? NextResponse.json({ ok: true }) : bad("Eklenti bulunamadı ya da çalışır durumda değil", 404);
  }
  if (!body.keywords.length) return bad("En az bir arama kelimesi yaz");
  const ids = [...new Set(body.links.split(/\s+/).flatMap((l) => /etsy\.com\/.*?listing\/(\d+)/i.exec(l)?.[1] ?? /^\d{6,20}$/.exec(l)?.[0] ?? []))].slice(0, MAX_ADD);
  if (!ids.length) return bad("Etsy ürün linki bulunamadı");
  const r = await prisma.etsyRankTarget.createMany({ data: ids.map((listingId) => ({ listingId, keywords: body.keywords })), skipDuplicates: true });
  return NextResponse.json({ ok: true, added: r.count, existing: ids.length - r.count });
});

const PatchBody = z.object({ id: z.string().min(1).max(40), active: z.boolean().optional(), keywords: words.optional() });

export const PATCH = requireKaptan(async (req) => {
  const parsed = PatchBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad("Geçersiz istek");
  const { id, active, keywords } = parsed.data;
  if (keywords && !keywords.length) return bad("En az bir arama kelimesi yaz");
  const r = await prisma.etsyRankTarget.updateMany({ where: { id }, data: { active, ...(keywords ? { keywords, nextKeyword: 0 } : {}) } });
  return r.count ? NextResponse.json({ ok: true }) : bad("Ürün bulunamadı", 404);
});

export const DELETE = requireKaptan(async (req) => {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return bad("Geçersiz istek");
  await prisma.etsyRankTarget.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
});
