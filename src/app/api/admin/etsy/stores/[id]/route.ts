import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  paymentStatus: z.enum(["paid", "pending"]),
  plan: z.string().trim().min(1).max(40),
  planExpiresAt: z.string().datetime().nullable().optional(),
  automationActive: z.boolean(),
});

export const PATCH = requireAdmin(async (req, ctx) => {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { id } = await ctx.params;
  try {
    const current = await prisma.etsyStore.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    if (parsed.data.paymentStatus === "paid" && parsed.data.automationActive) {
      if (current.category === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
      const pricing = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: { category: current.category, subCategory: current.subCategory } } });
      const price = current.currency === "TRY" ? pricing?.priceTry : pricing?.priceUsd;
      if (!pricing?.active || !price || price <= 0) {
        return NextResponse.json({ error: "Önce bu kategori için satış fiyatı gir" }, { status: 409 });
      }
    }
    const store = await prisma.etsyStore.update({
      where: { id },
      data: {
        paymentStatus: parsed.data.paymentStatus,
        plan: parsed.data.plan,
        planExpiresAt: parsed.data.planExpiresAt === undefined ? undefined : parsed.data.planExpiresAt ? new Date(parsed.data.planExpiresAt) : null,
        automationActive: parsed.data.paymentStatus === "paid" && parsed.data.automationActive,
        nextRunAt: parsed.data.paymentStatus === "paid" && parsed.data.automationActive ? new Date() : null,
      },
      select: { id: true, paymentStatus: true, plan: true, automationActive: true, nextRunAt: true },
    });
    return NextResponse.json({ store });
  } catch (err) {
    console.error("[admin/etsy/stores PATCH]", err);
    return NextResponse.json({ error: "Mağaza güncellenemedi" }, { status: 500 });
  }
});
