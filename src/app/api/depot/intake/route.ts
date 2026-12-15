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
import { IntakeProductSchema, buildDepotData, isSaleProven, type IntakeProduct } from "@/lib/depot-intake";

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

  const products: IntakeProduct[] = [];
  let skipped = 0;
  let unproven = 0;
  for (const raw of parsed.data.products) {
    const item = IntakeProductSchema.safeParse(raw);
    if (item.success) {
      // Depo yalnız SATIŞI KANITLI ürün tutar (soldCount >= 1): kanıtsız ürün ne yeni oluşur ne mevcut güncellenir.
      if (isSaleProven(item.data)) products.push(item.data);
      else unproven++;
    } else {
      skipped++;
      console.warn("[depot/intake] geçersiz ürün atlandı:", JSON.stringify(item.error.flatten().fieldErrors));
    }
  }
  if (unproven > 0) {
    console.warn(`[depot/intake] satış kanıtı olmayan ${unproven} ürün atlandı (soldCount < 1)`);
  }
  if (products.length === 0) {
    // Kanıtsız ürün istemci hatası DEĞİL: 200 döner, Radar yeniden denemesin.
    if (unproven > 0) return NextResponse.json({ ok: true, created: 0, updated: 0, skipped, unproven });
    return NextResponse.json(
      { error: "Partideki hiçbir ürün şemayı geçemedi", skipped },
      { status: 400 }
    );
  }

  // Hangi ASIN'ler zaten depoda — findUnique döngüsü DEĞİL. IN(...) parçalanır ki
  // parti büyüse bile Postgres parametre sınırına (~65535) takılmasın.
  const existingAsins = new Set<string>();
  for (const part of chunk(products.map((p) => p.asin), DB_CHUNK)) {
    const rows = await prisma.depotProduct.findMany({ where: { asin: { in: part } }, select: { asin: true } });
    for (const r of rows) existingAsins.add(r.asin);
  }
  const newProducts = products.filter((p) => !existingAsins.has(p.asin));
  const updateProducts = products.filter((p) => existingAsins.has(p.asin));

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
      prisma.depotProduct.update({ where: { asin: p.asin }, data: buildDepotData(p) })
    );
  }

  return NextResponse.json({ ok: true, created: newProducts.length, updated: updateProducts.length, skipped, unproven });
});
