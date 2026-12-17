import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { saveEtsyImage } from "@/lib/etsy/media";
import { sniffImageMime } from "@/lib/etsy/photo-core";
import { EtsyReferenceSchema, ETSY_REFERENCE_MAX_BYTES } from "@/lib/schemas/etsy-reference";

/** Admin onaylı ürün referansı VPS Etsy medya hacmine kopyalanır. */
export const POST = requireAdmin(async (req) => {
  try {
    const form = await req.formData();
    const parsed = EtsyReferenceSchema.safeParse({
      category: form.get("category"), subCategory: form.get("subCategory"),
    });
    if (!parsed.success) return NextResponse.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > ETSY_REFERENCE_MAX_BYTES) {
      return NextResponse.json({ error: "Görsel 15 MB altında olmalı" }, { status: 400 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!sniffImageMime(bytes)) return NextResponse.json({ error: "JPEG, PNG veya WebP görsel gerekli" }, { status: 400 });
    const referenceImage = await saveEtsyImage(bytes);
    const price = await prisma.etsyCatalogPrice.upsert({
      where: { category_subCategory: parsed.data },
      create: { ...parsed.data, referenceImage },
      update: { referenceImage },
      select: { category: true, subCategory: true, referenceImage: true },
    });
    return NextResponse.json({ data: price }, { status: 201 });
  } catch (error) {
    console.error("[admin/etsy/references POST]", error);
    return NextResponse.json({ error: "Referans görsel kaydedilemedi" }, { status: 500 });
  }
});
