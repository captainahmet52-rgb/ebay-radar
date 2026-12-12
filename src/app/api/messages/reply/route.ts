// POST /api/messages/reply {id, body} — alıcı mesajına elle cevap (eBay Trading AddMemberMessageRTQ,
// otomatik cevapla AYNI fonksiyon: src/lib/ebay/trading.ts replyToQuestion).
// Güvenlik: Zod doğrulama, sahiplik kontrolü, kullanıcı başına saatte 20 cevap, link/e-posta/telefon yasağı.
// Mesaj içeriği ve token loglanmaz.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { rateLimitAsync } from "@/lib/rate-limit";
import { getValidToken } from "@/lib/ebay/oauth";
import { replyToQuestion } from "@/lib/ebay/trading";
import { ReplyBody, REPLY_RATE_LIMIT, canReplyTo, offPlatformProblem } from "@/lib/ebay/messages-core";

export const POST = requireAuth(async (req, { userId }) => {
  const json = await req.json().catch(() => null);
  const parsed = ReplyBody.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  }
  const { id, body } = parsed.data;

  const problem = offPlatformProblem(body);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const rl = await rateLimitAsync(`msg-reply:${userId}`, REPLY_RATE_LIMIT.max, REPLY_RATE_LIMIT.windowMs);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Çok fazla cevap gönderdin. ${Math.ceil(rl.retryAfterSeconds / 60)} dk sonra tekrar dene.` },
      { status: 429 }
    );
  }

  try {
    // Sahiplik: mesaj kullanıcının KENDİ mağazasına ait olmalı
    const msg = await prisma.ebayBuyerMessage.findFirst({
      where: { id, ebayAccount: { userId } },
      select: {
        id: true,
        ebayAccountId: true,
        messageId: true,
        itemId: true,
        sender: true,
        status: true,
        ebayAccount: { select: { marketplace: true } },
      },
    });
    if (!msg) return NextResponse.json({ error: "Mesaj bulunamadı" }, { status: 404 });
    if (!canReplyTo(msg)) {
      return NextResponse.json({ error: "Bu mesaja buradan cevap verilemez (zaten cevaplanmış veya vaka kaydı)." }, { status: 409 });
    }

    const token = await getValidToken(msg.ebayAccountId);
    const ack = await replyToQuestion(msg.ebayAccount.marketplace, token, {
      itemId: msg.itemId as string,
      parentMessageId: msg.messageId,
      recipientId: msg.sender as string,
      body,
    });
    const ok = ack.ack === "Success" || ack.ack === "Warning";
    if (!ok) {
      const error = ack.errors.join("; ").slice(0, 300);
      await prisma.ebayBuyerMessage.update({ where: { id: msg.id }, data: { status: "failed", error } });
      return NextResponse.json({ error: `eBay mesajı kabul etmedi: ${error}` }, { status: 502 });
    }
    await prisma.ebayBuyerMessage.update({
      where: { id: msg.id },
      data: { status: "replied", reply: body, error: null, handledAt: new Date() },
    });
    return NextResponse.json({ data: { id: msg.id, status: "replied", reply: body } });
  } catch (err) {
    console.error("[messages/reply POST]", err instanceof Error ? err.message : "hata");
    return NextResponse.json({ error: "Mesaj gönderilemedi. Biraz sonra tekrar dene." }, { status: 500 });
  }
});
