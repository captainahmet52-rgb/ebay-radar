import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimitAsync } from "@/lib/rate-limit";
import { recordPing } from "@/lib/etsy/extension-sync";

const schema = z.object({
  clientId: z.string().trim().min(6).max(120),
  version: z.string().max(20).nullable().optional(),
  error: z.string().max(300).nullable().optional(),
});

/** POST /api/etsy/extension/ping — eklenti "buradayım" der (VDS'ten, oturumsuz). */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const limit = await rateLimitAsync(`etsy-ext-ping:${parsed.data.clientId}`, 30, 10 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Çok sık" }, { status: 429 });
  const store = await recordPing(parsed.data.clientId, parsed.data.version ?? null, parsed.data.error ?? null);
  if (!store) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
