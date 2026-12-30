// "ÜRÜN GELMEDİ" VAKALARI (eBay INR inquiry) — alıcı mesaj yazmadan doğrudan vaka açarsa.
// Her 15 dk (ebay-messages işçisi): satıcı cevabı bekleyen vakalar çekilir. Elimizde
// Amazon teslim fotoğrafı varsa fotoğraf alıcıya gider + vakaya açıklama yazılır;
// yoksa kullanıcıya Telegram'dan haber verilir. Aynı vaka iki kez işlenmez
// (EbayBuyerMessage'a "inquiry:<id>" olarak kaydedilir).
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";
import { getValidToken } from "@/lib/ebay/oauth";
import { searchInquiriesAwaitingSeller, sendInquiryMessage } from "@/lib/ebay/post-order";
import { answerInquiryWithPhoto } from "@/lib/delivery-photo/service";
import { notifyUserTelegram } from "@/lib/telegram";

export interface InquirySyncSummary {
  found: number;
  answered: number;
  escalated: number;
}

export async function syncAccountInquiries(ebayAccountId: string): Promise<InquirySyncSummary> {
  const summary: InquirySyncSummary = { found: 0, answered: 0, escalated: 0 };
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { id: true, userId: true, ebayUserId: true, ebayUsername: true, marketplace: true },
  });
  if (!account) return summary;

  const token = await getValidToken(ebayAccountId);
  const inquiries = await searchInquiriesAwaitingSeller(account.marketplace, token);
  summary.found = inquiries.length;

  for (const inq of inquiries) {
    const created = await prisma.ebayBuyerMessage
      .create({
        data: {
          ebayAccountId,
          messageId: `inquiry:${inq.inquiryId}`,
          itemId: inq.itemId,
          sender: inq.buyer,
          subject: "Item not received inquiry",
          body: `eBay "ürün gelmedi" vakası #${inq.inquiryId}`,
          category: "complaint",
          receivedAt: inq.createdAt ? new Date(inq.createdAt) : null,
        },
        select: { id: true },
      })
      .catch(() => null);
    if (!created) continue; // daha önce işlendi

    const r = await answerInquiryWithPhoto({
      ebayAccountId,
      marketplace: account.marketplace,
      accessToken: token,
      inquiryId: inq.inquiryId,
      itemId: inq.itemId,
      buyer: inq.buyer,
      sendToInquiry: (content) => sendInquiryMessage(account.marketplace, token, inq.inquiryId, content),
    });

    if (r.answered) {
      summary.answered++;
      await prisma.ebayBuyerMessage.update({
        where: { id: created.id },
        data: { status: "replied", reply: r.reply, handledAt: new Date() },
      });
      await notifyUserTelegram(
        account.userId,
        [
          `📸 eBay (${storeName(account)}) — "ürün gelmedi" vakası otomatik cevaplandı`,
          `Vaka: #${inq.inquiryId} · Ürün: ${inq.itemId ?? "?"}`,
          r.photoSent ? "Teslim fotoğrafı alıcıya eBay mesajıyla gönderildi." : "Fotoğraf mesajı gitmedi; vakaya teslim bilgisi yazıldı.",
          "Alıcı vakayı eBay'e taşırsa (escalate) sen bak.",
        ].join("\n")
      );
    } else {
      summary.escalated++;
      await prisma.ebayBuyerMessage.update({
        where: { id: created.id },
        data: { status: r.reason === "failed" ? "failed" : "escalated", error: r.error ?? null, handledAt: new Date() },
      });
      await notifyUserTelegram(
        account.userId,
        [
          `⚠️ eBay (${storeName(account)}) — "ürün gelmedi" vakası açıldı, SENİN bakman gerekiyor`,
          `Vaka: #${inq.inquiryId} · Ürün: ${inq.itemId ?? "?"}`,
          r.reason === "no_photo" ? "Bu sipariş için teslim fotoğrafı yok." : `Otomatik cevap gönderilemedi: ${r.error ?? ""}`,
        ].join("\n")
      );
    }
  }
  return summary;
}
