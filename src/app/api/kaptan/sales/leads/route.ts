// POST /api/kaptan/sales/leads — "+ Numara ekle" (Kaptan ve admin). Aynı telefon varsa "Bu numara zaten kayıtlı".
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { createLead, SalesError } from "@/lib/kaptan/sales";
import { createLeadSchema } from "@/lib/kaptan/sales-core";

export const POST = requireKaptan(async (req) => {
  const parsed = createLeadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    const lead = await createLead(parsed.data);
    return NextResponse.json({ ok: true, id: lead.id });
  } catch (err) {
    if (err instanceof SalesError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[kaptan-sales] numara eklenemedi:", err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "Numara eklenemedi" }, { status: 500 });
  }
});
