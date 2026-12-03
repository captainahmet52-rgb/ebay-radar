// POST /api/orders/[id]/tracking — takip numarasını ELLE gir (ücretsiz) ve istenirse
// hemen eBay'e yükle. TrackCaptain kapatıldığı için (2026-12-03) kargo yükleme yolu bu.
// Body: { trackingNumber, carrier, push?: boolean (varsayılan true) }
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { pushTrackingToEbay, setOrderTracking } from "@/lib/ebay/fulfill-order";
import { CARRIERS } from "@/lib/carriers";

const Body = z.object({
  trackingNumber: z.string().min(8).max(60),
  carrier: z.string().min(2).max(40),
  push: z.boolean().optional().default(true),
});

export const GET = requireAuth(async () => NextResponse.json({ carriers: CARRIERS }));

export const POST = requireAuth(async (req, { userId, params }) => {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Takip numarası ve kargo firması gerekli" }, { status: 400 });
  }
  try {
    const saved = await setOrderTracking(id, userId, parsed.data.trackingNumber, parsed.data.carrier);
    if (!parsed.data.push) return NextResponse.json({ ok: true, ...saved, pushed: false });
    const pushed = await pushTrackingToEbay(id);
    return NextResponse.json({ ok: true, ...pushed, pushed: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Takip kaydedilemedi";
    const status = /bulunamadı/.test(msg) ? 404 : /geçersiz|tanınmadı|zaten/.test(msg) ? 400 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
});
