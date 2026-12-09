import { NextResponse } from "next/server";
import { z } from "zod";
import { ingestOrders } from "@/lib/etsy/extension-sync";
import { extensionGate } from "@/lib/etsy/extension-route";

const MAX_BYTES = 3 * 1024 * 1024;

const schema = z.object({
  clientId: z.string().trim().min(6).max(120),
  version: z.string().max(20).nullable().optional(),
  payload: z.unknown(),
});

/** POST /api/etsy/extension/orders — eklenti Etsy sipariş verisini ham gönderir; burada ayrıştırılır. */
export async function POST(req: Request) {
  const size = Number(req.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) return NextResponse.json({ error: "Veri çok büyük" }, { status: 413 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return NextResponse.json({ error: "Veri çok büyük" }, { status: 413 });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const store = await extensionGate(req, parsed.data.clientId, "etsy-ext-orders", 20);
  if (store instanceof NextResponse) return store;
  try {
    const saved = await ingestOrders(store, parsed.data.clientId, parsed.data.version ?? null, parsed.data.payload);
    return NextResponse.json({ ok: true, saved });
  } catch (err) {
    console.error("[etsy/extension/orders]", err);
    return NextResponse.json({ error: "Kaydedilemedi" }, { status: 500 });
  }
}
