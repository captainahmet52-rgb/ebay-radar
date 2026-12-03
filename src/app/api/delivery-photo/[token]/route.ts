// GET /api/delivery-photo/[token] — teslim fotoğrafı (JPEG).
// eBay Picture Services görseli buradan indirir; panelde sahibi de bu adresi görür.
// Adres tahmin edilemez (24 bayt rastgele anahtar), arama motorlarına kapalı.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PHOTO_MAX_AGE_DAYS } from "@/lib/delivery-photo/core";

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

export async function GET(_req: NextRequest, { params }: { params: Promise<Record<string, string>> }) {
  const { token } = await params;
  if (!TOKEN.test(token ?? "")) return new NextResponse(null, { status: 404 });
  const photo = await prisma.deliveryPhoto.findUnique({
    where: { token },
    select: { image: true, createdAt: true },
  });
  const maxAgeMs = PHOTO_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  if (!photo || Date.now() - photo.createdAt.getTime() > maxAgeMs) {
    return new NextResponse(null, { status: 404 });
  }
  return new NextResponse(new Uint8Array(photo.image), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=3600",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}
