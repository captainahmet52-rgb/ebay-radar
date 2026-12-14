// Mağaza bağlantısı koptu bildirimi — TEK nokta. İleride WhatsApp kanalı da BURAYA eklenecek.
import { notifyUserTelegram } from "@/lib/telegram";
import { notifyEbayStoreDisconnected } from "@/lib/admin-notify";

export interface DisconnectedStore {
  id: string;
  userId: string;
  ebayUserId: string;
}

export async function notifyStoreDisconnected(account: DisconnectedStore): Promise<void> {
  // Mağaza sahibi: Telegram bağlı değilse sessizce geçer; hata admin bildirimini engellemez
  await notifyUserTelegram(
    account.userId,
    `⚠️ ${account.ebayUserId} mağazanın eBay bağlantısı koptu. Yeni ilanlar gönderilemiyor. ` +
      `Mağazalarım sayfasından "Yeniden bağla" ile düzelt.`
  ).catch(() => false);

  await notifyEbayStoreDisconnected(account.userId, account.ebayUserId);
}
