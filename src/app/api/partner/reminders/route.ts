// GET  /api/partner/reminders — benim hatırlatmalarım
// POST /api/partner/reminders — yeni hatırlatma (tek seferlik / tekrarlı)
import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/access";
import { ReminderError, createReminder, listReminders } from "@/lib/partner/reminders";
import { reminderCreateSchema } from "@/lib/partner/reminders-core";

export const GET = requirePartner(async (_req, { userId }) => {
  return NextResponse.json({ reminders: await listReminders(userId) }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = requirePartner(async (req, { userId }) => {
  const parsed = reminderCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    return NextResponse.json({ reminder: await createReminder(userId, parsed.data) }, { status: 201 });
  } catch (err) {
    if (err instanceof ReminderError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[partner-reminders] oluşturulamadı:", err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "Hatırlatma kaydedilemedi" }, { status: 500 });
  }
});
