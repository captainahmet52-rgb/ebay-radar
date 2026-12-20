// GET/PUT /api/kaptan/settings
//   - auto order posta kodu listeleri (US + UK): bot ürünü stokta bulamazsa "Deliver to"ya
//     bu listeden sırayla girer (Kaptan + admin)
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { cleanZipList, getZipList, OPS_KEYS, setOps } from "@/lib/ops/settings";

export const GET = requireKaptan(async () => {
  const [us, uk] = await Promise.all([getZipList("US"), getZipList("UK")]);
  return NextResponse.json({ zips: { US: us, UK: uk } });
});

const Body = z.object({ market: z.enum(["US", "UK"]), zips: z.array(z.string().max(12)).max(100) });

export const PUT = requireKaptan(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;
  const clean = cleanZipList(body.market, body.zips);
  await setOps(OPS_KEYS.zipList(body.market), clean);
  return NextResponse.json({ ok: true, zips: clean, dropped: body.zips.filter((z) => z.trim()).length - clean.length });
});
