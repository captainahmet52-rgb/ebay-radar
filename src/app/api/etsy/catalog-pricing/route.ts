import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export interface CatalogPriceEntry { cost?: number; salePrice?: number; referenceImage?: string }
export interface CatalogPricingResponse {
  usdRate: number;
  prices: Record<string, CatalogPriceEntry>;
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  try {
    const rows = await prisma.etsyCatalogPrice.findMany({ where: { active: true } });
    const prices: Record<string, CatalogPriceEntry> = {};
    for (const row of rows) {
      prices[`${row.category}:${row.subCategory}`] = {
        ...(row.priceTry ? { salePrice: row.priceTry } : {}),
        ...(row.referenceImage ? { referenceImage: row.referenceImage } : {}),
      };
    }
    const response: CatalogPricingResponse = { usdRate: 0, prices };
    return NextResponse.json(response);
  } catch (err) {
    console.error("[etsy/catalog-pricing]", err);
    return NextResponse.json({ error: "Fiyat verisi alınamadı" }, { status: 500 });
  }
}
