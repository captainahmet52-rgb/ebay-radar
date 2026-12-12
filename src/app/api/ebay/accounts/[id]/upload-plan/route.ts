import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { countThemeForAccount, getUploadProfileView } from "@/lib/ebay/upload-profile";
import {
  isPriceRangeValid,
  normalizeCategories,
  priorityUntilFrom,
  uploadProfileSchema,
} from "@/lib/ebay/upload-strategy";

/**
 * GET  → mağaza profili görünümü (kategoriler, fiyat bantları, hazır sayısı, plan, abonelik tavsiyesi).
 * GET ?keyword=Christmas → tema araması: kelimeyle eşleşen hazır ürün sayısı.
 * Yalnız kullanıcının KENDİ mağazası (sahiplik sorguda — IDOR yok).
 */
export const GET = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const keyword = new URL(req.url).searchParams.get("keyword");
    if (keyword !== null) {
      const count = await countThemeForAccount(userId, id, keyword);
      if (count === null) {
        return NextResponse.json({ error: "Geçersiz kelime veya mağaza bulunamadı" }, { status: 400 });
      }
      return NextResponse.json({ count });
    }
    const view = await getUploadProfileView(userId, id);
    if (!view) {
      return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    }
    return NextResponse.json({ data: view });
  } catch (err) {
    console.error("[ebay/accounts/:id/upload-plan GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

/**
 * Mağaza profilini/yükleme stratejisini KISMİ günceller: günlük limit (null = öneriyi izle), kategori
 * profili (≤5), eBay satış fiyatı bandı, fiyat stratejisi, onay modu, tema (7 gün), otomatik artış.
 */
export const PATCH = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;
    const parsed = uploadProfileSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? "Geçersiz istek";
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    const body = parsed.data;

    const existing = await prisma.ebayAccount.findFirst({
      where: { id, userId },
      select: { ebayPriceMin: true, ebayPriceMax: true, autoIncreaseEnabled: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    }

    const min = body.ebayPriceMin !== undefined ? body.ebayPriceMin : existing.ebayPriceMin;
    const max = body.ebayPriceMax !== undefined ? body.ebayPriceMax : existing.ebayPriceMax;
    if (!isPriceRangeValid(min, max)) {
      return NextResponse.json({ error: "En düşük fiyat, en yüksek fiyattan büyük olamaz" }, { status: 400 });
    }

    const { priorityKeyword, uploadCategories, ...rest } = body;
    const data = {
      ...rest,
      ...(uploadCategories !== undefined ? { uploadCategories: normalizeCategories(uploadCategories) } : {}),
      ...(priorityKeyword !== undefined
        ? { priorityKeyword, priorityUntil: priorityKeyword === null ? null : priorityUntilFrom() }
        : {}),
      // Otomatik artış yeniden açılınca sayaç sıfırdan başlasın (ilk çalıştırma başlangıç noktasını yazar)
      ...(body.autoIncreaseEnabled === true && !existing.autoIncreaseEnabled ? { autoIncreaseLastAt: null } : {}),
    };

    // Sahiplik where'de (updateMany) — başkasının mağazasına yazılamaz
    const res = await prisma.ebayAccount.updateMany({ where: { id, userId }, data });
    if (res.count === 0) {
      return NextResponse.json({ error: "eBay hesabı bulunamadı veya erişim yetkiniz yok" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...body });
  } catch (err) {
    console.error("[ebay/accounts/:id/upload-plan PATCH]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
