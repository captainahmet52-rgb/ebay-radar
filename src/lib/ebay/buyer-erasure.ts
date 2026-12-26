import { prisma } from "@/lib/prisma";

/**
 * eBay hesap kapatma bildirimi geldiğinde alıcıya ait kişisel veriyi siler/anonimleştirir.
 * eBay kullanıcı adı ya da değişmez userId gönderebilir; siparişlerde ikisinden biri durabilir.
 */
export async function eraseBuyerData(identifiers: string[]): Promise<void> {
  const ids = identifiers.filter((s) => s.trim() !== "");
  if (ids.length === 0) return;

  const buyer = { in: ids, mode: "insensitive" as const };
  // Biten sipariş: gönderilmiş ya da tamamlanmış/iptal. Açık ödenmiş sipariş adresine hâlâ muhtaç.
  // shortcut: açık siparişin adresi burada silinmez, saklama süresi işi eklenince o temizler
  const finishedOrder = {
    buyerUsername: buyer,
    OR: [{ shippedAt: { not: null } }, { fulfillmentStatus: { in: ["fulfilled", "cancelled"] } }],
  };

  await prisma.$transaction([
    prisma.deliveryPhoto.deleteMany({ where: { order: finishedOrder } }),
    prisma.order.updateMany({
      where: finishedOrder,
      data: {
        buyerUsername: null,
        shipToName: null,
        shipToLine1: null,
        shipToLine2: null,
        shipToCity: null,
        shipToState: null,
        shipToZip: null,
        shipToCountry: null,
        shipToPhone: null,
        // Nota alıcı bilgisi yazılmış olabilir
        sellerNote: null,
      },
    }),
    // Satır kalır: messageId poller'ın mesajı yeniden içe aktarmasını engeller.
    prisma.ebayBuyerMessage.updateMany({
      where: { sender: buyer },
      data: { sender: null, subject: null, body: "[silindi]", reply: null },
    }),
  ]);
}
