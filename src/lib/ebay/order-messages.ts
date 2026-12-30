// Alıcıya otomatik sipariş mesajlarını gönderir. Aynı mesaj iki kez GİTMEZ:
// önce OrderBuyerMessage (orderId, kind) tekil kaydı alınır, sonra gönderilir.
// Alıcı bilgisi loglanmaz.
import { Prisma } from "@prisma/client";
import { storeName } from "@/lib/store-name";
import { prisma } from "@/lib/prisma";
import { getValidToken } from "@/lib/ebay/oauth";
import { sendMessageToPartner } from "@/lib/ebay/trading";
import type { TradingAck } from "@/lib/ebay/trading-parser";
import {
  ORDER_MESSAGE_KINDS,
  ORDER_MESSAGE_MAX_ATTEMPTS,
  ORDER_MESSAGE_SUBJECTS,
  fillOrderMessage,
  orderMessageWhere,
  parseOrderMessageSettings,
  type OrderMessageKind,
} from "@/lib/ebay/order-messages-core";

const MAX_PER_RUN = 40;
const AMBIGUOUS = "Yanıt alınamadı (mesaj gitmiş olabilir), tekrar denenmedi.";

interface Account {
  id: string;
  userId: string;
  marketplace: string;
}

/** Kaydı sahiplen; başkası aldıysa null. */
async function claim(
  orderId: string,
  kind: OrderMessageKind,
  previous?: { id: string; attempts: number }
): Promise<string | null> {
  if (previous) {
    const r = await prisma.orderBuyerMessage.updateMany({
      where: { id: previous.id, status: "failed", attempts: previous.attempts },
      data: { status: "sending", attempts: { increment: 1 }, error: null },
    });
    return r.count === 1 ? previous.id : null;
  }
  try {
    const created = await prisma.orderBuyerMessage.create({ data: { orderId, kind }, select: { id: true } });
    return created.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
    throw err;
  }
}

export async function sendOrderMessagesForAccount(
  account: Account,
  rawSettings: unknown,
  now = new Date()
): Promise<{ sent: number; failed: number }> {
  const settings = parseOrderMessageSettings(rawSettings);
  const summary = { sent: 0, failed: 0 };
  let budget = MAX_PER_RUN;
  let token: string | null = null;

  for (const kind of ORDER_MESSAGE_KINDS) {
    const { since, text } = settings[kind];
    if (!since || budget <= 0) continue;
    const orders = await prisma.order.findMany({
      where: {
        userId: account.userId,
        listing: { ebayAccountId: account.id, ebayListingId: { not: null } },
        buyerUsername: { not: null },
        ...orderMessageWhere(kind, since, now),
        OR: [
          { buyerMessages: { none: { kind } } },
          { buyerMessages: { some: { kind, status: "failed", attempts: { lt: ORDER_MESSAGE_MAX_ATTEMPTS } } } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: budget,
      select: {
        id: true,
        buyerUsername: true,
        trackingNumber: true,
        carrierCode: true,
        listing: { select: { ebayListingId: true, product: { select: { title: true } } } },
        buyerMessages: { where: { kind }, select: { id: true, attempts: true } },
      },
    });

    for (const order of orders) {
      const itemId = order.listing.ebayListingId;
      const buyer = order.buyerUsername;
      if (!itemId || !buyer) continue;
      // Token kayıttan ÖNCE: alınamazsa sipariş "sending"de takılmaz
      token ??= await getValidToken(account.id);
      const recordId = await claim(order.id, kind, order.buyerMessages[0]);
      if (!recordId) continue;
      budget--;

      let ack: TradingAck | null = null;
      try {
        ack = await sendMessageToPartner(account.marketplace, token, {
          itemId,
          recipientId: buyer,
          subject: ORDER_MESSAGE_SUBJECTS[kind],
          body: fillOrderMessage(text, {
            item: order.listing.product?.title ?? "your item",
            tracking: order.trackingNumber,
            carrier: order.carrierCode,
          }),
        });
      } catch {
        // ağ hatası / zaman aşımı: aşağıda belirsiz sayılır
      }

      const ok = ack?.ack === "Success" || ack?.ack === "Warning";
      // Yalnız eBay'in açık "Failure" yanıtı yeniden denenir
      const rejected = ack?.ack === "Failure" && !ack.errors.includes("XML ayrıştırılamadı");
      await prisma.orderBuyerMessage.update({
        where: { id: recordId },
        data: ok
          ? { status: "sent", sentAt: new Date(), error: null }
          : rejected
            ? { status: "failed", error: ack!.errors.join("; ").split(buyer).join("alıcı").slice(0, 300) }
            : { status: "failed", attempts: ORDER_MESSAGE_MAX_ATTEMPTS, error: AMBIGUOUS },
      });
      if (ok) summary.sent++;
      else summary.failed++;
    }
  }
  return summary;
}

/** Tüm uygun mağazalar, sırayla. Bir mağazanın hatası ötekini durdurmaz. */
export async function sendAllOrderMessages(log: (line: string) => unknown): Promise<void> {
  const accounts = await prisma.ebayAccount.findMany({
    where: { isActive: true, needsReauth: false, user: { orderMessages: { not: Prisma.DbNull } } },
    select: { id: true, userId: true, ebayUserId: true, ebayUsername: true, marketplace: true, user: { select: { orderMessages: true } } },
    take: 500,
  });
  for (const acc of accounts) {
    try {
      const s = await sendOrderMessagesForAccount(acc, acc.user.orderMessages);
      if (s.sent || s.failed) await log(`${storeName(acc)}: ${s.sent} sipariş mesajı gönderildi, ${s.failed} hata`);
    } catch (err) {
      await log(`${storeName(acc)}: sipariş mesajları gönderilemedi — ${err instanceof Error ? err.name : "hata"}`);
    }
  }
}
