// GET  /api/kaptan/assistant → sohbet geçmişi (son 50)
// POST /api/kaptan/assistant → { message } → soru + cevap (günde 40 mesaj)
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { AssistantError, askAssistant, listChat, messageSchema } from "@/lib/kaptan/assistant";

export const maxDuration = 60;

export const GET = requireKaptan(async (_req, { userId }) => {
  return NextResponse.json({ messages: await listChat(userId) }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = requireKaptan(async (req, { userId }) => {
  const parsed = messageSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    const r = await askAssistant(userId, parsed.data.message);
    return NextResponse.json({ ok: true, user: r.user, assistant: r.assistant });
  } catch (err) {
    if (err instanceof AssistantError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[kaptan-assistant] hata:", err instanceof Error ? err.message : "bilinmeyen hata");
    return NextResponse.json({ error: "Yardımcı şu an cevap veremiyor" }, { status: 500 });
  }
});
