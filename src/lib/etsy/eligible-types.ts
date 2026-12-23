import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY } from "@/lib/etsy-catalog";
import { hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";
import { selectableTypes } from "@/lib/etsy/store-selection";

export function eligibleTypesWhere(input: { category: string; productTypes?: readonly string[] | null; currency: string }): Prisma.EtsyCatalogPriceWhereInput {
  return {
    category: input.category,
    subCategory: { in: selectableTypes(input.category, input.productTypes) },
    active: true,
    referenceImage: { not: null },
    OR: input.currency === "TRY" ? [{ priceTry: { gt: 0 } }] : [{ priceUsd: { gt: 0 } }],
  };
}

/** Seçim üretime hazır mı? Hazırsa null, değilse satıcıya gösterilecek mesaj. */
export async function selectionProblem(input: { category: string; subCategory: string; productTypes: readonly string[]; currency: string }): Promise<string | null> {
  const { category, subCategory, currency } = input;
  if (category === ETSY_CUSTOM_CATEGORY) return null;
  if (subCategory === ETSY_MIXED_SUBCATEGORY) {
    const ready = await prisma.etsyCatalogPrice.count({ where: eligibleTypesWhere(input) });
    return ready ? null : "Karışık üretim için fiyatı ve referans görseli hazır en az bir ürün gerekli";
  }
  const pricing = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: { category, subCategory } } });
  if (!pricing?.active || !hasEtsyCatalogPrice(pricing, currency)) return "Önce kategori satış fiyatı tanımlanmalı";
  if (category === "3D" && !pricing.referenceImage) return "Önce bu 3D ürünün referans görseli yüklenmeli";
  return null;
}
