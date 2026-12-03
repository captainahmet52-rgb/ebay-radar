// Varyasyonlu ilan grupları — GET: kullanıcının grupları, POST: seçili ilanlardan grup kur.
// Grup kurulunca ilk üyenin yayın işi kuyruğa girer; worker grubu TEK ilan olarak yayınlar.
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { publishListingQueue } from "@/lib/queues";
import { readStoredDetails } from "@/lib/amazon-details";
import { MAX_MEMBERS, MIN_MEMBERS, groupTitleFrom, isValidPlan, planVariants, type VariantPlan } from "@/lib/ebay/variations";

export const GET = requireAuth(async (_req, { userId }) => {
  const groups = await prisma.ebayVariationGroup.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      listings: {
        select: { id: true, variantAspects: true, currentPrice: true, currentQty: true, product: { select: { asin: true, title: true, imageUrl: true } } },
      },
    },
  });
  return NextResponse.json({ data: groups });
});

const PostSchema = z.object({
  listingIds: z.array(z.string().min(1)).min(MIN_MEMBERS).max(MAX_MEMBERS),
  // İsteğe bağlı elle plan: {variesBy:["Color"], values:{listingId:{Color:"Black"}}}
  plan: z
    .object({
      variesBy: z.array(z.string().min(2).max(30)).min(1).max(2),
      values: z.record(z.record(z.string().min(1).max(65))),
    })
    .optional(),
});

export const POST = requireAuth(async (req, { userId }) => {
  const parsed = PostSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: `En az ${MIN_MEMBERS}, en fazla ${MAX_MEMBERS} ilan seç` }, { status: 400 });
  }
  const ids = [...new Set(parsed.data.listingIds)];
  const listings = await prisma.listing.findMany({
    where: { id: { in: ids }, userId },
    include: { product: { select: { title: true, asin: true, amazonDetails: true } } },
  });
  if (listings.length !== ids.length) {
    return NextResponse.json({ error: "İlanlardan bazıları bulunamadı" }, { status: 404 });
  }
  const accountIds = new Set(listings.map((l) => l.ebayAccountId));
  if (accountIds.size !== 1) {
    return NextResponse.json({ error: "Tüm ilanlar aynı eBay mağazasında olmalı" }, { status: 400 });
  }
  if (listings.some((l) => l.variationGroupId)) {
    return NextResponse.json({ error: "İlanlardan biri zaten bir varyasyon grubunda" }, { status: 409 });
  }
  if (listings.some((l) => l.isLegacy)) {
    return NextResponse.json({ error: "İçe aktarılmış eski ilanlar gruplanamaz" }, { status: 400 });
  }

  const members = listings.map((l) => ({
    listingId: l.id,
    title: l.product.title ?? l.product.asin,
    specs: readStoredDetails(l.product.amazonDetails)?.specs ?? {},
  }));
  const plan: VariantPlan | null = parsed.data.plan ?? (await planVariants(members));
  if (!plan || !isValidPlan(plan, ids)) {
    return NextResponse.json(
      { error: "Ürünler arasındaki fark (renk/beden) bulunamadı ya da iki ürün aynı seçeneğe sahip — elle belirt" },
      { status: 422 }
    );
  }

  const first = listings.find((l) => l.id === ids[0]) ?? listings[0];
  const ebayAccountId = first.ebayAccountId;
  const group = await prisma.$transaction(async (tx) => {
    const g = await tx.ebayVariationGroup.create({
      data: {
        userId,
        ebayAccountId,
        groupKey: `LEAN-GRP-${randomUUID()}`,
        title: groupTitleFrom(first.product.title ?? first.product.asin, plan, first.id) || "Variation listing",
        variesBy: plan.variesBy,
      },
    });
    for (const l of listings) {
      await tx.listing.update({
        where: { id: l.id },
        data: { variationGroupId: g.id, variantAspects: plan.values[l.id] },
      });
    }
    return g;
  });

  await publishListingQueue.add(
    "publish-listing",
    { listingId: first.id, ebayAccountId },
    { jobId: `publish-listing-${first.id}-group-${Date.now()}` }
  );

  return NextResponse.json({ data: { id: group.id, title: group.title, variesBy: plan.variesBy, values: plan.values } }, { status: 201 });
});
