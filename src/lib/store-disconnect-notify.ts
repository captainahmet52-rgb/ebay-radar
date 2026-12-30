// Mağaza bağlantısı koptu bildirimi — TEK nokta. İleride WhatsApp kanalı da BURAYA eklenecek.
import { prisma } from "@/lib/prisma";
import { notifyUserTelegram } from "@/lib/telegram";
import { notifyEbayStoreDisconnected } from "@/lib/admin-notify";
import { notifyOwner } from "@/lib/ops/notify";
import { storeName } from "@/lib/store-name";

export interface DisconnectedStore {
  id: string;
  userId: string;
  ebayUserId: string;
  ebayUsername?: string | null;
}

const HOUR_MS = 3600_000;
/** İlk uyarıdan hemen sonra ikinci mesaj gitmesin. */
const REMINDER_MIN_AGE_MS = 12 * HOUR_MS;
/** Terk edilmiş mağazaya sonsuza kadar yazma. */
const REMINDER_MAX_AGE_MS = 7 * 24 * HOUR_MS;

/** Mağaza sahibine yazar; ulaşmazsa sistem sahibine haber verir. Telegram hatası fırlatılmaz. */
async function messageStoreOwner(account: DisconnectedStore, text: string): Promise<boolean> {
  const sent = await notifyUserTelegram(account.userId, text).catch(() => false);
  if (!sent) {
    await notifyOwner(
      "urgent",
      `${storeName(account)} mağazasının bağlantısı kopuk ama müşteriye Telegram mesajı ulaşmadı ` +
        `(Telegram bağlı değil ya da gönderim başarısız). Müşteriye kendin haber ver.`
    );
  }
  return sent;
}

export async function notifyStoreDisconnected(account: DisconnectedStore): Promise<void> {
  await messageStoreOwner(
    account,
    `⚠️ ${storeName(account)} mağazanın eBay bağlantısı koptu. Yeni ilanlar gönderilemiyor. ` +
      `Mağazalarım sayfasından "Yeniden bağla" ile düzelt.`
  );

  await notifyEbayStoreDisconnected(account.userId, storeName(account));
}

/** Günlük: hâlâ kopuk olan aktif mağazaların sahibine hatırlatma (kopmadan sonraki ilk 7 gün). */
export async function remindDisconnectedStores(now = new Date()): Promise<{ total: number; sent: number }> {
  const stores = await prisma.ebayAccount.findMany({
    where: {
      isActive: true,
      needsReauth: true,
      reauthSince: {
        gte: new Date(now.getTime() - REMINDER_MAX_AGE_MS),
        lte: new Date(now.getTime() - REMINDER_MIN_AGE_MS),
      },
    },
    select: { id: true, userId: true, ebayUserId: true, ebayUsername: true },
  });

  let sent = 0;
  for (const store of stores) {
    const ok = await messageStoreOwner(
      store,
      `⏰ Hatırlatma: ${storeName(store)} mağazanın eBay bağlantısı hâlâ kopuk. Yeni ilanlar gönderilemiyor. ` +
        `Mağazalarım sayfasından "Yeniden bağla" ile düzelt.`
    );
    if (ok) sent++;
  }
  return { total: stores.length, sent };
}
