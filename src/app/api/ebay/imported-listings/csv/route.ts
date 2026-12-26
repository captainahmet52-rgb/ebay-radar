import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { approveAndTrack } from "@/lib/ebay/listing-import";
import { extractPairs } from "@/lib/asin-csv";

const MAX_ROWS = 500; // nginx 15 sn: büyük dosyayı istemci parça parça gönderir

const bodySchema = z.object({
  ebayAccountId: z.string().min(1),
  csv: z.string().min(1).max(2 * 1024 * 1024),
});

// POST /api/ebay/imported-listings/csv — satıcının verdiği ilan no → ASIN eşlemesi.
// "Onayla ve takibe al" ile aynı yoldan geçer (approveAndTrack).
export const POST = requireAuth(async (req, { userId }) => {
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Geçersiz veri" }, { status: 400 });
    const { ebayAccountId, csv } = parsed.data;

    const account = await prisma.ebayAccount.findFirst({ where: { id: ebayAccountId, userId }, select: { id: true } });
    if (!account) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });

    const { pairs, invalid } = extractPairs(csv);
    if (pairs.length > MAX_ROWS) {
      return NextResponse.json({ error: `Tek istekte en çok ${MAX_ROWS} satır` }, { status: 400 });
    }

    const rows = await prisma.importedListing.findMany({
      where: { userId, ebayAccountId, ebayItemId: { in: pairs.map((p) => p.itemId) } },
      select: { id: true, ebayItemId: true, detectedAsin: true, matchStatus: true, trackingEnabled: true, linkedListingId: true },
    });
    const byItem = new Map(rows.map((r) => [r.ebayItemId, r]));
    const result = { eslesen: 0, zatenVar: 0, farkli: 0, bulunamadi: 0, gecersiz: invalid, acilamadi: 0, hata: null as string | null };

    // Sıralı: kota kontrolü ve aynı ASIN'in upsert'i yarışmasın
    for (const { itemId, asin } of pairs) {
      const il = byItem.get(itemId);
      if (!il) {
        result.bulunamadi++;
        continue;
      }
      if (il.trackingEnabled || il.linkedListingId || il.matchStatus === "confirmed") {
        if (il.detectedAsin === asin) result.zatenVar++;
        else result.farkli++;
        continue;
      }
      try {
        const claimed = await prisma.importedListing.updateMany({
          where: { id: il.id, trackingEnabled: false, linkedListingId: null, matchStatus: { not: "confirmed" } },
          data: { detectedAsin: asin, matchStatus: "review", matchReason: "CSV ile verildi" },
        });
        if (claimed.count === 0) {
          result.zatenVar++;
          continue;
        }
        const approved = await approveAndTrack(il.id);
        if (approved.ok) result.eslesen++;
        else {
          result.acilamadi++;
          result.hata = approved.error;
        }
      } catch (err) {
        console.error("[imported-listings/csv satır]", err);
        result.acilamadi++;
        result.hata = "Takip açılamadı";
      }
    }

    return NextResponse.json({ data: result });
  } catch (err) {
    console.error("[imported-listings/csv POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
