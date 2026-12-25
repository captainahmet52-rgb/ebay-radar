import { NextResponse } from "next/server";
import { z } from "zod";
import { extensionGate } from "@/lib/etsy/extension-route";
import { attachListingIds } from "@/lib/etsy/listing-ids";

const Body = z.object({
  clientId: z.string().trim().min(1).max(120),
  listings: z.array(z.object({ listingId: z.string().regex(/^\d{6,20}$/), title: z.string().min(1).max(300) })).min(1).max(100),
});

/** POST /api/etsy/extension/listings — satıcının ilan listesinde görünen numara + başlıklar. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const store = await extensionGate(req, parsed.data.clientId, "etsy-ext-listings", 60);
  if (store instanceof NextResponse) return store;
  try {
    return NextResponse.json({ ok: true, saved: await attachListingIds(store.id, parsed.data.listings) });
  } catch (err) {
    console.error("[etsy/extension/listings]", err);
    return NextResponse.json({ error: "Kaydedilemedi" }, { status: 500 });
  }
}
