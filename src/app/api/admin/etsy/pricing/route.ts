import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { isValidCatalogPair } from "@/lib/etsy-catalog";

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
  const price = await prisma.etsyCatalogPrice.upsert({
    where: { category_subCategory: { category, subCategory } },
    create: { category, subCategory, priceTry, priceUsd },
    update: { priceTry, priceUsd },
  });
  return NextResponse.json({ price });
});
