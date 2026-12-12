// POST /api/kaptan/sales/leads/[id] — numara işlemleri:
//   claim   → "Bu Numarayı Al" (atomik, kişi başı en fazla 3 açık numara)
//   outcome → görüşme sonucu (Açmadı / Randevu / Satış oldu / İlgilenmiyor / Sonra ara / Yanlış numara)
//   phone   → telefonu olmayan (kayıt) numaraya telefon ekle (yalnız üstlenen)
//   release → havuza geri koy (yalnız admin)
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { claimLead, releaseLead, reportOutcome, SalesError, setLeadPhone } from "@/lib/kaptan/sales";
import { outcomeSchema, setPhoneSchema } from "@/lib/kaptan/sales-core";

const IdSchema = z.string().min(1).max(60);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }),
  z.object({ action: z.literal("release") }),
  z.object({ action: z.literal("outcome") }).merge(outcomeSchema),
  z.object({ action: z.literal("phone") }).merge(setPhoneSchema),
]);

export const POST = requireKaptan(async (req, { userId, role, params }) => {
  const id = IdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Geçersiz numara" }, { status: 400 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;

  try {
    switch (body.action) {
      case "claim":
        await claimLead(userId, id.data);
        break;
      case "release":
        if (role !== "admin") return NextResponse.json({ error: "Bu işlem yalnız yönetici içindir" }, { status: 403 });
        await releaseLead(id.data);
        break;
      case "phone":
        await setLeadPhone(userId, id.data, body.phone);
        break;
      case "outcome":
        await reportOutcome(userId, id.data, {
          outcome: body.outcome,
          note: body.note,
          appointmentAt: body.appointmentAt ? new Date(body.appointmentAt) : undefined,
        });
        break;
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof SalesError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[kaptan-sales] işlem hatası:", err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "İşlem yapılamadı" }, { status: 500 });
  }
});
