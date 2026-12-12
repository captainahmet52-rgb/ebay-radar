// GET/PUT /api/kaptan/settings
//   - auto order posta kodu listeleri (US + UK): bot ürünü stokta bulamazsa "Deliver to"ya
//     bu listeden sırayla girer (Kaptan + admin)
//   - scannerPrimary: stok kontrolünü eklentiler yapsın, ScrapingBee yalnız yedek (yalnız admin)
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { scannerSummary } from "@/lib/scanner/agents";
import { scannerPrimaryBlockers } from "@/lib/scanner/primary-guard";
import { cleanZipList, getZipList, isScannerPrimary, OPS_KEYS, setOps } from "@/lib/ops/settings";

export const GET = requireKaptan(async () => {
  const [us, uk, scannerPrimary] = await Promise.all([getZipList("US"), getZipList("UK"), isScannerPrimary()]);
  return NextResponse.json({ zips: { US: us, UK: uk }, scannerPrimary });
});

const Body = z.union([
  z.object({ market: z.enum(["US", "UK"]), zips: z.array(z.string().max(12)).max(100) }),
  z.object({ scannerPrimary: z.boolean() }),
]);

export const PUT = requireKaptan(async (req, { role }) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;
  if ("scannerPrimary" in body) {
    if (role !== "admin") return NextResponse.json({ error: "Bu ayarı yalnız admin değiştirir" }, { status: 403 });
    // Açarken güvenlik: ürünü olan her pazarda yeterli kapasite + çevrimiçi eklenti şart (kapatmak her zaman serbest)
    if (body.scannerPrimary) {
      const blockers = scannerPrimaryBlockers((await scannerSummary()).markets);
      if (blockers.length) {
        return NextResponse.json(
          { error: `Eklentiler ana kaynak yapılamaz — stok kontrolü aksar. ${blockers.join(" · ")}. ScrapingBee ana kaynak kalsın.` },
          { status: 409 }
        );
      }
    }
    await setOps(OPS_KEYS.scannerPrimary, body.scannerPrimary);
    return NextResponse.json({ ok: true, scannerPrimary: body.scannerPrimary });
  }
  const clean = cleanZipList(body.market, body.zips);
  await setOps(OPS_KEYS.zipList(body.market), clean);
  return NextResponse.json({ ok: true, zips: clean, dropped: body.zips.filter((z) => z.trim()).length - clean.length });
});
