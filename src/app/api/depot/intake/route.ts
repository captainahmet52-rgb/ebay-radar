// POST /api/depot/intake — Radar sisteminden (urun-radari) depoya ürün kabulü.
// Radar keşif yapar (rakip eBay mağazası → Amazon ASIN eşleşmesi + satış
// kanıtı + marj hesabı) ve bulduklarını buraya gönderir; stok/fiyat takibi
// ve listeleme TAMAMEN bu projenin sorumluluğundadır (poll-product/repricer).
// Ürün şeması + veri dönüşümü: src/lib/depot-intake.ts (rakip ilan alanları dahil, isteğe bağlı).
// Kimlik: Authorization: Bearer ${CRON_SECRET} (requireCron — Radar'ın
// .env'indeki EBAY_DEPOT_SECRET ile aynı değer olmalı).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCron } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { chunk, runBatched, DB_CHUNK, DB_CONCURRENCY } from "@/lib/batch";
import { IntakeProductSchema, buildDepotData, depotRankScore, isSaleProven, SOURCE_SELLERS_MAX, type IntakeProduct } from "@/lib/depot-intake";
import { riskyProductReason } from "@/lib/risky-product";
import { classifyDepotPrime } from "@/lib/depot-prime";

// Gövde zarfı gevşek doğrulanır; ürünler TEK TEK doğrulanır — 500 ürünlük
// partide tek bozuk kayıt (ör. geçersiz imageUrl) tüm partiyi düşürmesin.
const IntakeBodySchema = z.object({
  products: z.array(z.unknown()).min(1).max(500),
});

export const POST = requireCron(async (req) => {
  const parsed = IntakeBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Geçersiz gövde", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const validProducts: IntakeProduct[] = [];
  let skipped = 0;
  let unproven = 0;
  let risky = 0;
  for (const raw of parsed.data.products) {
    const item = IntakeProductSchema.safeParse(raw);
    if (item.success) {
      // Depo yalnız SATIŞI KANITLI ürün tutar (soldCount >= 1): kanıtsız ürün ne yeni oluşur ne mevcut güncellenir.
      if (!isSaleProven(item.data)) unproven++;
      // Gıda / medikal / takviye: depoya girmez (ne oluşur ne güncellenir)
      else if (riskyProductReason({ title: item.data.title, categoryPath: item.data.competitorCategoryPath })) risky++;
      else validProducts.push(item.data);
    } else {
      skipped++;
      console.warn("[depot/intake] geçersiz ürün atlandı:", JSON.stringify(item.error.flatten().fieldErrors));
    }
  }
  if (unproven > 0) {
    console.warn(`[depot/intake] satış kanıtı olmayan ${unproven} ürün atlandı (soldCount < 1)`);
  }
  if (risky > 0) {
    console.warn(`[depot/intake] riskli (gıda/medikal/takviye) ${risky} ürün atlandı`);
  }
  if (validProducts.length === 0) {
    // Kanıtsız/riskli ürün istemci hatası DEĞİL: 200 döner, Radar yeniden denemesin.
    if (unproven > 0 || risky > 0) return NextResponse.json({ ok: true, created: 0, updated: 0, skipped, unproven, risky });
    return NextResponse.json(
      { error: "Partideki hiçbir ürün şemayı geçemedi", skipped },
      { status: 400 }
    );
  }

  // Depo ülke bazlıdır: satır anahtarı (asin, amazonMarket). Aynı ASIN'in UK push'ı US satırına DOKUNMAZ.
  const key = (asin: string, market: string) => `${market}:${asin}`;
  // Parti içi tekrar (aynı ASIN + pazar): en çok satan rakip ilan kazanır — iki create / çift update yarışı olmasın.
  const byRank = [...validProducts].sort((a, b) => depotRankScore(a) - depotRankScore(b));
  const products = [...new Map(byRank.map((p) => [key(p.asin, p.amazonMarket), p])).values()];

  // Hangi (ASIN, pazar) zaten depoda — findUnique döngüsü DEĞİL. IN(...) parçalanır ki
  // parti büyüse bile Postgres parametre sınırına (~65535) takılmasın.
  const existingKeys = new Set<string>();
  for (const part of chunk(products.map((p) => p.asin), DB_CHUNK)) {
    const rows = await prisma.depotProduct.findMany({ where: { asin: { in: part } }, select: { asin: true, amazonMarket: true } });
    for (const r of rows) existingKeys.add(key(r.asin, r.amazonMarket));
  }
  const newProducts = products.filter((p) => !existingKeys.has(key(p.asin, p.amazonMarket)));
  const updateProducts = products.filter((p) => existingKeys.has(key(p.asin, p.amazonMarket)));

  // Yeni ürünler parçalı createMany (N kez create DEĞİL; tek dev insert de DEĞİL).
  for (const part of chunk(newProducts, DB_CHUNK)) {
    await prisma.depotProduct.createMany({
      data: part.map((p) => ({ asin: p.asin, ...buildDepotData(p) })),
      skipDuplicates: true, // yarış durumunda (aynı ASIN başka push'ta oluştu) sessizce atla
    });
  }

  // Güncellemeler updateMany ile YAPILAMAZ (her satıra farklı veri) — sınırsız
  // Promise.all yerine SINIRLI eş zamanlılık (bağlantı havuzunu boğmaz).
  if (updateProducts.length > 0) {
    await runBatched(updateProducts, DB_CONCURRENCY, (p) =>
      prisma.depotProduct.update({ where: { asin_amazonMarket: { asin: p.asin, amazonMarket: p.amazonMarket } }, data: buildDepotData(p) })
    );
  }

  // Satıcı izi: parti içi tekrarlar dahil tüm satıcılar EKLENİR. Tek atomik UPDATE (satır kilidi +
  // koşul yeniden denetlenir) → eşzamanlı istekler birbirini ezmez. Sorgu sayısı = (satıcı, pazar) sayısı.
  const bySeller = new Map<string, { seller: string; market: string; asins: Set<string> }>();
  for (const p of validProducts) {
    if (!p.sourceSeller) continue;
    const k = `${p.amazonMarket}:${p.sourceSeller}`;
    const group = bySeller.get(k) ?? { seller: p.sourceSeller, market: p.amazonMarket, asins: new Set<string>() };
    group.asins.add(p.asin);
    bySeller.set(k, group);
  }
  await runBatched([...bySeller.values()], DB_CONCURRENCY, (g) => prisma.$executeRaw`
    UPDATE "DepotProduct" SET "sourceSellers" = array_append("sourceSellers", ${g.seller})
    WHERE "amazonMarket" = ${g.market} AND "asin" = ANY(${[...g.asins]}::text[])
      AND NOT (${g.seller} = ANY("sourceSellers")) AND cardinality("sourceSellers") < ${SOURCE_SELLERS_MAX}`);

  // Prime Deposu: bayrağı hâlâ null olanları sınıflandır (taze tarama varsa onu kullan, yoksa kuyruğa al).
  // Sınıflandırma hatası kabulü ASLA düşürmez; Radar isPrime'ı yazamaz (şemada yok, buildDepotData'da yok).
  try {
    await classifyDepotPrime(products.map((p) => ({ asin: p.asin, market: p.amazonMarket })));
  } catch (e) {
    console.warn("[depot/intake] Prime sınıflandırması yapılamadı:", e instanceof Error ? e.message : e);
  }

  return NextResponse.json({ ok: true, created: newProducts.length, updated: updateProducts.length, skipped, unproven, risky });
});
