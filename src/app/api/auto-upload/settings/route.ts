import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { isMarketplaceDisabled, MARKETPLACE_DISABLED_MESSAGE } from "@/lib/ebay-markets";
import { marginTiersSchema } from "@/lib/margin-tiers";
import { Prisma } from "@prisma/client";

const settingsSchema = z.object({
  autoUploadEnabled:     z.boolean(),
  uploadSchedule:        z.enum(["every_2h","every_4h","every_6h","every_12h","daily","weekly","manual"]),
  uploadScheduleHour:    z.number().int().min(0).max(23),
  uploadDailyLimit:      z.number().int().min(1).max(500),
  uploadMinProfit:       z.number().min(0),
  uploadMinMarginPct:    z.number().min(0).max(100),
  uploadMinAmazonPrice:  z.number().min(0),
  uploadMaxAmazonPrice:  z.number().min(0),
  uploadPrimeOnly:       z.boolean(),
  uploadSoldWithinDays:  z.number().int().nullable(),
  uploadSourceMarket:    z.enum(["US","UK","DE","AU"]),
  uploadEbaySite:        z.enum(["EBAY_US","EBAY_GB","EBAY_DE","EBAY_AU"]),
  uploadProfitMarginPct: z.number().min(0).max(100),
  uploadQuantity:        z.number().int().min(1),
  uploadAutoPublish:     z.boolean(),
  // eBay sipariş gelince otomatik takip al + eBay'e yükle (opsiyonel — geriye uyumlu)
  ebayAutoFulfill:       z.boolean().optional(),
  // Uluslararası / çapraz pazar maliyetleri (src/lib/cross-market.ts)
  ebayIntlFeePct:        z.number().min(0).max(10).optional(),
  ebayFxFeePct:          z.number().min(0).max(10).optional(),
  crossExtraPct:         z.number().min(0).max(20).optional(),
  crossExtraFixed:       z.number().min(0).optional(),
  uploadMarginTiers:     marginTiersSchema.nullable().optional(),
  uploadMinProfitAmount: z.number().min(0).max(1000).optional(),
  uploadMaxDeliveryDays: z.number().int().min(1).max(60).nullable().optional(),
  ebayStripBrand:        z.boolean().optional(),
  ebayPhotosInDescription: z.boolean().optional(),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      autoUploadEnabled:     true,
      uploadSchedule:        true,
      uploadScheduleHour:    true,
      uploadDailyLimit:      true,
      uploadMinProfit:       true,
      uploadMinMarginPct:    true,
      uploadMinAmazonPrice:  true,
      uploadMaxAmazonPrice:  true,
      uploadPrimeOnly:       true,
      uploadSoldWithinDays:  true,
      uploadSourceMarket:    true,
      uploadEbaySite:        true,
      uploadProfitMarginPct: true,
      uploadQuantity:        true,
      uploadAutoPublish:     true,
      ebayAutoFulfill:       true,
      ebayIntlFeePct:        true,
      ebayFxFeePct:          true,
      crossExtraPct:         true,
      crossExtraFixed:       true,
      uploadMarginTiers:     true,
      uploadMinProfitAmount: true,
      uploadMaxDeliveryDays: true,
      ebayStripBrand:        true,
      ebayPhotosInDescription: true,
    },
  });

  if (!user) return NextResponse.json({ error: "Kullanıcı bulunamadı" }, { status: 404 });
  return NextResponse.json(user);
}

export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz veri", details: parsed.error.flatten() }, { status: 400 });
  }

  // Kapalı pazar (Avrupa/DE): hedef eBay sitesi olarak kaydedilemez
  if (isMarketplaceDisabled(parsed.data.uploadEbaySite)) {
    return NextResponse.json({ error: MARKETPLACE_DISABLED_MESSAGE }, { status: 400 });
  }

  const { uploadMarginTiers, ...rest } = parsed.data;
  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data: {
      ...rest,
      ...(uploadMarginTiers === undefined ? {} : { uploadMarginTiers: uploadMarginTiers === null ? Prisma.DbNull : uploadMarginTiers }),
    },
    select: {
      autoUploadEnabled:     true,
      uploadSchedule:        true,
      uploadScheduleHour:    true,
      uploadDailyLimit:      true,
      uploadMinProfit:       true,
      uploadMinMarginPct:    true,
      uploadMinAmazonPrice:  true,
      uploadMaxAmazonPrice:  true,
      uploadPrimeOnly:       true,
      uploadSoldWithinDays:  true,
      uploadSourceMarket:    true,
      uploadEbaySite:        true,
      uploadProfitMarginPct: true,
      uploadQuantity:        true,
      uploadAutoPublish:     true,
      ebayAutoFulfill:       true,
      ebayIntlFeePct:        true,
      ebayFxFeePct:          true,
      crossExtraPct:         true,
      crossExtraFixed:       true,
      uploadMarginTiers:     true,
      uploadMinProfitAmount: true,
      uploadMaxDeliveryDays: true,
      ebayStripBrand:        true,
      ebayPhotosInDescription: true,
    },
  });

  return NextResponse.json({ ok: true, data: updated });
}
