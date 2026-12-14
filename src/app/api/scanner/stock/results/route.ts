// POST /api/scanner/stock/results — stok kontrol sonuçları → poll-product (eBay fiyat/stok).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateScanner } from "@/lib/scanner/agents";
import { markLastWork } from "@/lib/scanner/last-work";
import { submitStockResults } from "@/lib/scanner/stock";

const Item = z.object({
  productId: z.string().min(1).max(40),
  asin: z.string().regex(/^[A-Z0-9]{10}$/),
  title: z.string().max(500).nullish(),
  imageUrl: z.string().max(1000).nullish(),
  priceText: z.string().max(60).nullish(),
  availabilityText: z.string().max(300).nullish(),
  hasBuyBox: z.boolean(),
  buyingChoicesOnly: z.boolean().optional(),
  notFound: z.boolean().optional(),
  // Buy-box Prime sinyali — Prime ürün eBay'de hızlı (2 gün) kargo politikasıyla yayınlanır
  isPrime: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const agent = await authenticateScanner(req);
  if (!agent) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });
  if (agent.role !== "stock") return NextResponse.json({ error: "Bu eklentinin görevi stok kontrol değil" }, { status: 403 });
  const parsed = z.object({ results: z.array(Item).max(25) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz sonuç verisi" }, { status: 400 });
  const out = await submitStockResults(agent, parsed.data.results);
  // Gerçek iş: en az bir sonuç kabul edildi (takılma tespiti için son iş zamanı)
  if (out.accepted > 0) await markLastWork(agent.id);
  return NextResponse.json({ ok: true, ...out });
}
