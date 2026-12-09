import { NextResponse } from "next/server";
import { z } from "zod";
import { recordPing } from "@/lib/etsy/extension-sync";
import { extensionGate } from "@/lib/etsy/extension-route";

const schema = z.object({
  clientId: z.string().trim().min(6).max(120),
  version: z.string().max(20).nullable().optional(),
  error: z.string().max(300).nullable().optional(),
});

/** POST /api/etsy/extension/ping — eklenti "buradayım" der (VDS'ten; Bearer eklenti anahtarı). */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const store = await extensionGate(req, parsed.data.clientId, "etsy-ext-ping", 30);
  if (store instanceof NextResponse) return store;
  await recordPing(store, parsed.data.clientId, parsed.data.version ?? null, parsed.data.error ?? null);
  return NextResponse.json({ ok: true });
}
