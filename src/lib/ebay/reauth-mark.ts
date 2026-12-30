// Mağazayı "bağlantı koptu" olarak işaretler ve YALNIZ false→true geçişinde bildirir (spam yok).
import { prisma } from "@/lib/prisma";
import { notifyStoreDisconnected } from "@/lib/store-disconnect-notify";
import { REAUTH_REASON } from "@/lib/ebay/reauth";

/** @returns true = bu çağrı işareti koydu (ilk geçiş); false = zaten işaretliydi. */
export async function markAccountNeedsReauth(accountId: string): Promise<boolean> {
  const res = await prisma.ebayAccount.updateMany({
    where: { id: accountId, needsReauth: false },
    data: { needsReauth: true, reauthSince: new Date(), reauthReason: REAUTH_REASON },
  });
  if (res.count === 0) return false;

  try {
    const account = await prisma.ebayAccount.findUnique({
      where: { id: accountId },
      select: { id: true, userId: true, ebayUserId: true, ebayUsername: true },
    });
    if (account) await notifyStoreDisconnected(account);
  } catch (err) {
    // Bildirim hatası işaretlemeyi bozmaz
    console.error("[ebay/reauth] bildirim gönderilemedi:", err instanceof Error ? err.message : err);
  }
  return true;
}
