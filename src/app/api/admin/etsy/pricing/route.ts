import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isValidCatalogPair } from "@/lib/etsy-catalog";
import { hasAnyEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";

export const GET = requireAdmin(async () => {
  const prices = await prisma.etsyCatalogPrice.findMany({ orderBy: [{ category: "asc" }, { subCategory: "asc" }] });
  return NextResponse.json({ prices }, { headers: { "Cache-Control": "no-store" } });
});

const schema = z.object({
  category: z.string().min(1),
  subCategory: z.string().min(1),
  priceTry: z.number().positive().nullable(),
  priceUsd: z.number().positive().nullable(),
});

export const PUT = requireAdmin(async (req) => {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isValidCatalogPair(parsed.data.category, parsed.data.subCategory)) {
    return NextResponse.json({ error: "Geçersiz fiyat/kategori" }, { status: 400 });
  }
  const { category, subCategory, priceTry, priceUsd } = parsed.data;
  const active = hasAnyEtsyCatalogPrice({ priceTry, priceUsd });
  const price = await prisma.$transaction(async (tx) => {
    const updated = await tx.etsyCatalogPrice.upsert({
      where: { category_subCategory: { category, subCategory } },
      create: { category, subCategory, priceTry, priceUsd, active },
      update: { priceTry, priceUsd, active },
    });
    const unavailableCurrencies = [
      ...(priceTry === null ? ["TRY"] : []),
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
