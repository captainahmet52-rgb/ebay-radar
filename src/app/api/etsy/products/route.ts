import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { etsyProductView } from "@/lib/etsy/serialize";
import { ETSY_UPLOAD_STALE_MS } from "@/lib/etsy/upload-stale";
import { EtsyProductBulkDeleteSchema, EtsyProductListSchema, ETSY_PRODUCT_PAGE_SIZE } from "@/lib/schemas/etsy-product-list";

function buildWhere(userId: string, filter: string, query: string): Prisma.EtsyProductWhereInput {
  return {
    userId,
    AND: [
      { status: { not: "archived" } },
      ...(filter === "failed" ? [{ status: "error" }]
        : filter === "uploaded" ? [{ status: { not: "error" } }, { uploadStatus: "uploaded" }]
        : filter === "waiting" ? [{ status: { not: "error" } }, { uploadStatus: { in: ["waiting", "processing", "uploading"] } }]
        : []),
    ],
    ...(query ? { OR: [
      { title: { contains: query, mode: "insensitive" } },
      { store: { name: { contains: query, mode: "insensitive" } } },
    ] } : {}),
  } as Prisma.EtsyProductWhereInput;
}

export const GET = requireAuth(async (req, { userId }) => {
  const parsed = EtsyProductListSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });

  const { page, filter, query } = parsed.data;
  const where = buildWhere(userId, filter, query);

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

export const DELETE = requireAuth(async (req, { userId }) => {
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 }); }
  const parsed = EtsyProductBulkDeleteSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek", issues: parsed.error.issues }, { status: 400 });
  const where: Prisma.EtsyProductWhereInput = "ids" in parsed.data
    ? { userId, status: { not: "archived" }, id: { in: parsed.data.ids } }
    : buildWhere(userId, parsed.data.filter, parsed.data.query);
  const cutoff = new Date(Date.now() - ETSY_UPLOAD_STALE_MS);
  try {
    const [waiting, remaining, inFlight] = await prisma.$transaction(async (tx) => {
      const activeWhere = { AND: [where, { OR: [
        { uploadStatus: { notIn: ["processing", "uploading"] } },
        { uploadStatus: { in: ["processing", "uploading"] }, updatedAt: { lt: cutoff } },
      ] }] } satisfies Prisma.EtsyProductWhereInput;
      const first = await tx.etsyProduct.updateMany({ where: { AND: [activeWhere, { uploadStatus: "waiting" }] }, data: { status: "archived", uploadStatus: "cancelled" } });
      const second = await tx.etsyProduct.updateMany({ where: { AND: [activeWhere, { uploadStatus: { not: "waiting" } }] }, data: { status: "archived" } });
      const skipped = await tx.etsyProduct.count({ where: { AND: [where, { uploadStatus: { in: ["processing", "uploading"] }, updatedAt: { gte: cutoff } }] } });
      return [first.count, second.count, skipped] as const;
    });
    return NextResponse.json({ data: { deleted: waiting + remaining, skipped: inFlight } });
  } catch (err) {
    console.error("[etsy/products bulk DELETE]", err);
    return NextResponse.json({ error: "Ürünler silinemedi" }, { status: 500 });
  }
});
