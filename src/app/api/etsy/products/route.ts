import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { etsyProductView } from "@/lib/etsy/serialize";
import { EtsyProductListSchema, ETSY_PRODUCT_PAGE_SIZE } from "@/lib/schemas/etsy-product-list";

export const GET = requireAuth(async (req, { userId }) => {
  const parsed = EtsyProductListSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });

  const { page, filter, query } = parsed.data;
  const where: Prisma.EtsyProductWhereInput = {
    userId,
    AND: [
      { status: { not: "archived" } },
      ...(filter === "failed" ? [{ status: "error" }]
        : filter === "uploaded" ? [{ status: { not: "error" } }, { uploadStatus: "uploaded" }]
        : filter === "waiting" ? [{ status: { not: "error" } }, { uploadStatus: { not: "uploaded" } }]
        : []),
    ],
    ...(query ? { OR: [
      { title: { contains: query, mode: "insensitive" } },
      { store: { name: { contains: query, mode: "insensitive" } } },
    ] } : {}),
  };

  try {
    const [products, total] = await Promise.all([
      prisma.etsyProduct.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * ETSY_PRODUCT_PAGE_SIZE,
        take: ETSY_PRODUCT_PAGE_SIZE,
      }),
      prisma.etsyProduct.count({ where }),
    ]);
    return NextResponse.json({ data: { products: products.map(etsyProductView), total, page, pageSize: ETSY_PRODUCT_PAGE_SIZE } });
  } catch (err) {
    console.error("[etsy/products GET]", err);
    return NextResponse.json({ error: "Ürünler alınamadı" }, { status: 500 });
  }
});
