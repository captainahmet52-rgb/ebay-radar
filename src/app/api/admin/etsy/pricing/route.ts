import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isValidCatalogPair } from "@/lib/etsy-catalog";
import { hasAnyEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";
import { etsyCatalogPricingSchema } from "@/lib/schemas/etsy-catalog-pricing";

export const GET = requireAdmin(async () => {
  const prices = await prisma.etsyCatalogPrice.findMany({ orderBy: [{ category: "asc" }, { subCategory: "asc" }] });
  return NextResponse.json({ prices }, { headers: { "Cache-Control": "no-store" } });
});

export const PUT = requireAdmin(async (req) => {
  const parsed = etsyCatalogPricingSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isValidCatalogPair(parsed.data.category, parsed.data.subCategory)) {
    return NextResponse.json({ error: "Geçersiz fiyat/kategori" }, { status: 400 });
  }
  const { category, subCategory, priceTry, priceUsd, costUsd, shippingUsd } = parsed.data;
  const active = hasAnyEtsyCatalogPrice({ priceTry, priceUsd });
  const price = await prisma.$transaction(async (tx) => {
    const updated = await tx.etsyCatalogPrice.upsert({
      where: { category_subCategory: { category, subCategory } },
      create: { category, subCategory, priceTry, priceUsd, costUsd, shippingUsd, active },
      update: { priceTry, priceUsd, ...(costUsd !== undefined ? { costUsd } : {}), ...(shippingUsd !== undefined ? { shippingUsd } : {}), active },
    });
    const unavailableCurrencies = [
      ...(priceTry === null && priceUsd === null ? ["TRY"] : []),
      ...(priceUsd === null ? ["USD"] : []),
    ];
    if (unavailableCurrencies.length > 0) {
      await tx.etsyStore.updateMany({
        where: { category, subCategory, currency: { in: unavailableCurrencies }, automationActive: true },
        data: { automationActive: false, nextRunAt: null },
      });
    }
    return updated;
  });
  return NextResponse.json({ price });
});
