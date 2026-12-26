import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { normalizeBrand } from "@/lib/ebay/vero";

const MAX_BRANDS = 200;
const INVALID = "Geçerli bir marka adı yaz";
const schema = z.object({ name: z.string().trim().min(2).max(60).regex(/^[^\p{Cc}]*$/u) });

export const GET = requireAuth(async (_req, { userId }) => {
  try {
    const data = await prisma.userBlockedBrand.findMany({
      where: { userId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    return NextResponse.json({ data });
  } catch (err) {
    console.error("[blocked-brands GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

export const POST = requireAuth(async (req, { userId }) => {
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    const normalized = parsed.success ? normalizeBrand(parsed.data.name) : "";
    if (!parsed.success || normalized.length < 2) {
      return NextResponse.json({ error: INVALID }, { status: 400 });
    }
    const key = { userId_normalized: { userId, normalized } };
    // Sınır yalnız yeni marka için; var olanı tekrar eklemek hata değil.
    // shortcut: sayım ve ekleme tek işlem değil; aynı anda istekler sınırı birkaç kayıt aşabilir.
    const existing = await prisma.userBlockedBrand.findUnique({ where: key, select: { id: true } });
    if (!existing && (await prisma.userBlockedBrand.count({ where: { userId } })) >= MAX_BRANDS) {
      return NextResponse.json({ error: `En fazla ${MAX_BRANDS} marka ekleyebilirsin` }, { status: 400 });
    }
    const data = await prisma.userBlockedBrand.upsert({
      where: key,
      create: { userId, name: parsed.data.name, normalized },
      update: {},
      select: { id: true, name: true },
    });
    return NextResponse.json({ data });
  } catch (err) {
    console.error("[blocked-brands POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
