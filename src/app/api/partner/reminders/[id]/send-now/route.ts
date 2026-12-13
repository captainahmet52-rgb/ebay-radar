// POST /api/partner/reminders/[id]/send-now — hatırlatmayı şimdi Telegram'a gönder (zamanlamayı değiştirmez)
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartner } from "@/lib/partner/access";
import { ReminderError, sendReminderNow } from "@/lib/partner/reminders";

const IdSchema = z.string().min(1).max(60);

export const POST = requirePartner(async (_req, { userId, params }) => {
  const id = IdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Geçersiz hatırlatma" }, { status: 400 });
  try {
    await sendReminderNow(userId, id.data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ReminderError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[partner-reminders] gönderilemedi:", err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "Gönderilemedi" }, { status: 500 });
  }
});
