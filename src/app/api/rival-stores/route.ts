// GET/POST /api/rival-stores — kullanıcının takip ettirdiği rakip mağazalar (en çok 10, yalnız EBAY_US).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { findListingSeller } from "@/lib/ebay/item-seller";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeSeller, parseItemId, RIVAL_MARKETPLACE, RIVAL_STORE_LIMIT } from "@/lib/rival-stores";

const FULL_ERROR = `En fazla ${RIVAL_STORE_LIMIT} rakip mağaza ekleyebilirsin.`;

export const GET = requireAuth(async (_req, { userId }) => {
  const stores = await prisma.userRivalStore.findMany({
    where: { userId, marketplace: RIVAL_MARKETPLACE },
    select: { id: true, sellerId: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const sellers = stores.map((s) => s.sellerId);
  const counts = sellers.length
    ? await prisma.$queryRaw<{ seller: string; n: number }[]>`
        SELECT s AS seller, count(*)::int AS n
        FROM "DepotProduct" d, unnest(d."sourceSellers") AS s
        WHERE d."sourceSellers" && ${sellers}::text[] AND s = ANY(${sellers}::text[])
          AND d."status" = 'active' AND d."amazonMarket" = 'US'
        GROUP BY s`
    : [];
  const bySeller = new Map(counts.map((c) => [c.seller, c.n]));
  return NextResponse.json({ data: stores.map((s) => ({ ...s, productCount: bySeller.get(s.sellerId) ?? 0 })), limit: RIVAL_STORE_LIMIT });
});

const Body = z.object({ seller: z.string().max(2000) });

export const POST = requireAuth(async (req, { userId }) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Satıcı kullanıcı adı gerekli." }, { status: 400 });
  const itemId = parseItemId(parsed.data.seller);
  let n: { seller: string } | { error: string };
  if (itemId) {
    // Liste doluysa eBay'e hiç gitme (kesin kontrol aşağıda, kilit altında)
    const current = await prisma.userRivalStore.findMany({ where: { userId }, select: { sellerId: true } });
    if (current.length >= RIVAL_STORE_LIMIT) return NextResponse.json({ error: FULL_ERROR }, { status: 409 });
    const rl = rateLimit(`rival-item:${userId}`, 20, 5 * 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Çok fazla deneme yaptın. Birkaç dakika sonra tekrar dene." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }
    try {
      const seller = await findListingSeller(itemId);
      if (!seller) {
        return NextResponse.json({ error: "Bu ilan bulunamadı. Linki kontrol et ya da satıcının kullanıcı adını yaz." }, { status: 404 });
      }
      n = { seller };
    } catch {
      return NextResponse.json({ error: "eBay şu an yanıt vermedi. Biraz sonra tekrar dene." }, { status: 502 });
    }
  } else {
    n = normalizeSeller(parsed.data.seller);
  }
  if ("error" in n) return NextResponse.json({ error: n.error }, { status: 400 });
  const { seller } = n;

  const own = await prisma.ebayAccount.findFirst({
    where: { userId, ebayUserId: { equals: seller, mode: "insensitive" } },
    select: { id: true },
  });
  if (own) return NextResponse.json({ error: "Kendi mağazanı rakip olarak ekleyemezsin." }, { status: 400 });

  // Kullanıcı başına kilit: eşzamanlı iki ekleme 10 sınırını aşamaz.
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rival:${userId}`}))`;
    const mine = await tx.userRivalStore.findMany({ where: { userId }, select: { sellerId: true } });
    if (mine.some((m) => m.sellerId === seller)) return "duplicate" as const;
    if (mine.length >= RIVAL_STORE_LIMIT) return "full" as const;
    return tx.userRivalStore.create({
      data: { userId, sellerId: seller, marketplace: RIVAL_MARKETPLACE },
      select: { id: true, sellerId: true, createdAt: true },
    });
  });
  if (result === "duplicate") return NextResponse.json({ error: "Bu mağaza zaten listende." }, { status: 409 });
  if (result === "full") return NextResponse.json({ error: FULL_ERROR }, { status: 409 });
  return NextResponse.json({ data: result }, { status: 201 });
});
