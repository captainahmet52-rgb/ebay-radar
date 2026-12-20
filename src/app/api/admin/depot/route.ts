import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { MIN_SOLD_COUNT } from "@/lib/depot-intake";

// Prime Deposu = isPrime true; Normal Depo = false veya null (henüz kontrol edilmedi).
const PRIME_WHERE: Prisma.DepotProductWhereInput = { isPrime: true };
const NORMAL_WHERE: Prisma.DepotProductWhereInput = { OR: [{ isPrime: false }, { isPrime: null }] };

// Depo yalnız satışı kanıtlı ürünü gösterir; kanıtsız eski satırlar DB'de pasif durur.
const PROVEN_WHERE: Prisma.DepotProductWhereInput = { soldCount: { gte: MIN_SOLD_COUNT } };

const MARKETS = ["US", "UK", "DE"] as const;

export const GET = requireAdmin(async (req) => {
  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const limit = Math.min(100, parseInt(searchParams.get("limit") ?? "50", 10));
  const skip = (page - 1) * limit;

  // Opsiyonel durum filtresi (active | review | rejected). Verilmezse tümü.
  const statusParam = searchParams.get("status");
  // Opsiyonel yükleme filtresi: yes = en az bir mağazaya yüklenmiş, no = boşta.
  const uploadedParam = searchParams.get("uploaded");
  // Depo sekmesi: prime | normal. Verilmezse (eski çağıranlar) tüm depo.
  const depotParam = searchParams.get("depot");
  if (depotParam !== null && depotParam !== "prime" && depotParam !== "normal") {
    return NextResponse.json({ error: "Geçersiz depo (prime | normal)" }, { status: 400 });
  }
  const tabWhere: Prisma.DepotProductWhereInput = depotParam === "prime" ? PRIME_WHERE : depotParam === "normal" ? NORMAL_WHERE : {};
  // Ülke: US | UK | DE. Verilmezse (eski çağıranlar) tüm ülkeler. Depo ülke bazlıdır.
  const marketParam = searchParams.get("market");
  if (marketParam !== null && !MARKETS.includes(marketParam as (typeof MARKETS)[number])) {
    return NextResponse.json({ error: "Geçersiz ülke (US | UK | DE)" }, { status: 400 });
  }
  const marketWhere: Prisma.DepotProductWhereInput = marketParam ? { amazonMarket: marketParam } : {};
  const scopeWhere: Prisma.DepotProductWhereInput = { AND: [tabWhere, marketWhere, PROVEN_WHERE] };

  // Yüklenmiş ürünler: ASIN'i depoyla (ASIN + ülke) eşleşen ve kapatılmamış en az bir
  // listing'i olan ürünler. Aynı ASIN başka ülkenin Product'ı ise bu ülkenin satırı "yüklendi" SAYILMAZ.
  const uploadedProducts = await prisma.product.findMany({
    where: { listings: { some: { status: { not: "ended" } } } },
    select: {
      asin: true,
      amazonMarket: true,
      _count: { select: { listings: { where: { status: { not: "ended" } } } } },
    },
  });
  const uploadedByKey = new Map(uploadedProducts.map((p) => [`${p.amazonMarket}:${p.asin}`, p._count.listings]));
  const asinsByMarket = new Map<string, string[]>();
  for (const p of uploadedProducts) asinsByMarket.set(p.amazonMarket, [...(asinsByMarket.get(p.amazonMarket) ?? []), p.asin]);
  const uploadedWhere: Prisma.DepotProductWhereInput = {
    OR: [...asinsByMarket].map(([amazonMarket, asins]) => ({ amazonMarket, asin: { in: asins } })),
  };
  const hasUploaded = asinsByMarket.size > 0; // OR: [] Prisma'da "hiçbiri" demek; NOT ile karışmasın

  const baseWhere: Prisma.DepotProductWhereInput = {
    ...(statusParam ? { status: statusParam } : {}),
    ...(uploadedParam === "yes"
      ? hasUploaded ? uploadedWhere : { id: { in: [] } }
      : uploadedParam === "no" && hasUploaded
        ? { NOT: uploadedWhere }
        : {}),
  };
  const where: Prisma.DepotProductWhereInput = { AND: [baseWhere, scopeWhere] };

  const [products, total, reviewCount, uploadedTotal, grandTotal, primeCount, normalCount] = await Promise.all([
    prisma.depotProduct.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { distributions: true } },
      },
    }),
    prisma.depotProduct.count({ where }),
    prisma.depotProduct.count({ where: { AND: [{ status: "review" }, scopeWhere] } }),
    // Başlık çipleri için: seçili ülke + sekmede kaç ürün en az bir mağazaya yüklenmiş
    hasUploaded ? prisma.depotProduct.count({ where: { AND: [uploadedWhere, scopeWhere] } }) : Promise.resolve(0),
    // Yükleme/durum filtresinden bağımsız ülke + sekme toplamı — "Boşta" sayısı bununla hesaplanır
    prisma.depotProduct.count({ where: scopeWhere }),
    // Sekme başlıkları: yükleme/durum filtresi uygulanmış, seçili ülkeye ait sayılar
    prisma.depotProduct.count({ where: { AND: [baseWhere, marketWhere, PROVEN_WHERE, PRIME_WHERE] } }),
    prisma.depotProduct.count({ where: { AND: [baseWhere, marketWhere, PROVEN_WHERE, NORMAL_WHERE] } }),
  ]);

  const data = products.map((p) => ({
    ...p,
    uploadedListings: uploadedByKey.get(`${p.amazonMarket}:${p.asin}`) ?? 0,
  }));

  return NextResponse.json({
    data,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      reviewCount,
      uploadedTotal,
      grandTotal,
      primeCount,
      normalCount,
    },
  });
});
