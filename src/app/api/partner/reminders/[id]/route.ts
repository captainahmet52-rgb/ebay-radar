// PATCH  /api/partner/reminders/[id] — düzenle / aç-kapa
// DELETE /api/partner/reminders/[id] — sil
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartner } from "@/lib/partner/access";
import { ReminderError, deleteReminder, updateReminder } from "@/lib/partner/reminders";
import { reminderUpdateSchema } from "@/lib/partner/reminders-core";

const IdSchema = z.string().min(1).max(60);

function fail(err: unknown): NextResponse {
  if (err instanceof ReminderError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[partner-reminders] işlem hatası:", err instanceof Error ? err.message : "bilinmeyen hata");
  return NextResponse.json({ error: "İşlem yapılamadı" }, { status: 500 });
}

export const PATCH = requirePartner(async (req, { userId, params }) => {
  const id = IdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Geçersiz hatırlatma" }, { status: 400 });
  const parsed = reminderUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    return NextResponse.json({ reminder: await updateReminder(userId, id.data, parsed.data) });
  } catch (err) {
    return fail(err);
  }
});

export const DELETE = requirePartner(async (_req, { userId, params }) => {
  const id = IdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Geçersiz hatırlatma" }, { status: 400 });
  try {
    await deleteReminder(userId, id.data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
});
