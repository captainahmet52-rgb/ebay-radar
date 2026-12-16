import { NextResponse } from "next/server";
import { extensionGate } from "@/lib/etsy/extension-route";
import { prisma } from "@/lib/prisma";

/** Reserve the oldest waiting product for this authenticated store. */
export async function POST(req: Request) {
  const clientId = new URL(req.url).searchParams.get("clientId")?.trim() ?? "";
  if (!clientId) return NextResponse.json({ error: "clientId gerekli" }, { status: 400 });
  const store = await extensionGate(req, clientId, "etsy-ext-products", 60);
  if (store instanceof NextResponse) return store;
  try {
    const current = await prisma.etsyStore.findUnique({
      where: { id: store.id },
      select: { status: true, paymentStatus: true, automationActive: true, planExpiresAt: true },
    });
    if (!current || current.status !== "active" || current.paymentStatus !== "paid" ||
        !current.automationActive || (current.planExpiresAt && current.planExpiresAt <= new Date())) {
      return NextResponse.json({ product: null });
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const product = await prisma.etsyProduct.findFirst({
        where: { storeId: store.id, uploadStatus: "waiting" },
        orderBy: { createdAt: "asc" },
        include: { store: { select: { currency: true } } },
      });
      if (!product) return NextResponse.json({ product: null });
      const claimed = await prisma.etsyProduct.updateMany({
        where: { id: product.id, storeId: store.id, uploadStatus: "waiting" },
        data: { uploadStatus: "processing" },
      });
      if (claimed.count === 1) {
        return NextResponse.json({ product: {
          id: product.id,
          title: product.title,
          description: product.description,
          tags: product.tags,
          price: product.price,
          images: product.images,
          category: product.category,
          sub_category: product.subCategory,
          stores: { currency: product.store.currency },
        } });
      }
    }
    return NextResponse.json({ product: null });
  } catch (err) {
    console.error("[etsy/extension/products POST]", err);
    return NextResponse.json({ error: "Ürün alınamadı" }, { status: 500 });
  }
}
