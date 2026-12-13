// POST /api/partner/sales/leads/[id] — numara işlemleri (Kaptan ile aynı kütüphane):
//   claim   → "Numarayı al" (atomik, kişi başı en fazla 3 açık numara)
//   outcome → görüşme sonucu (anlamlı sonuçlarda en az 30 karakter not)
//   phone   → telefonu olmayan numaraya telefon ekle (yalnız üstlenen)
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartner } from "@/lib/partner/access";
import { noteError } from "@/lib/partner/sales-rules";
import { claimLead, reportOutcome, SalesError, setLeadPhone } from "@/lib/kaptan/sales";
import { outcomeSchema, setPhoneSchema } from "@/lib/kaptan/sales-core";

const IdSchema = z.string().min(1).max(60);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim") }),
  z.object({ action: z.literal("outcome") }).merge(outcomeSchema),
  z.object({ action: z.literal("phone") }).merge(setPhoneSchema),
]);

export const POST = requirePartner(async (req, { userId, params }) => {
  const id = IdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Geçersiz numara" }, { status: 400 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  const body = parsed.data;

  if (body.action === "outcome") {
    const problem = noteError(body.outcome, body.note);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }

  try {
    switch (body.action) {
      case "claim":
        await claimLead(userId, id.data);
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
    console.error("[partner-sales] işlem hatası:", err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "İşlem yapılamadı" }, { status: 500 });
  }
});
