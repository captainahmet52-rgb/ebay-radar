// eBay'in kendi mesajlarını (kısıtlama / limit / politika) çeker, EbayNotice'a yazar, YENİ olanlar için uyarır.
// EbayBuyerMessage'tan ayrı: otomatik cevap botu bu mesajlara asla cevap yazamaz.
// Sahip: notifyOwner (ekip botu). Müşteri: müşteri botu (Telegram bağlıysa) + panelde Mesajlar sayfası.
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";
import { getValidToken } from "@/lib/ebay/oauth";
import { fetchEbayNoticeBodies, fetchEbayNoticeHeaders } from "@/lib/ebay/trading";
import { ALERT_KINDS, classifyNotice, customerNoticeText, ownerNoticeText } from "@/lib/ebay/notices-core";
import { notifyOwner } from "@/lib/ops/notify";
import { notifyUserTelegram } from "@/lib/telegram";

export const NOTICE_FIRST_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
const OVERLAP_MS = 24 * 60 * 60 * 1000;
/** Eski bildirimler sahibi/müşteriyi boğmasın: limit/politika yalnız son 48 saatte geleni uyarır. */
export const NOTICE_ALERT_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Kısıtlama (hesap dondurma) hâlâ yürürlükte olabilir: 14 güne kadar uyarılır. */
export const NOTICE_RESTRICTION_ALERT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const OWNER_DEDUPE_MS = 30 * 24 * 60 * 60 * 1000;

export interface NoticeSyncSummary {
  fetched: number;
  created: number;
  alerted: number;
  /** Uyarı türünde ama 48 saatten eski olduğu için BİLİNÇLİ atlanan (notifiedAt dolu, uyarı gitmedi) */
  skippedOld: number;
}

/** Bir mağazanın yeni eBay mesajlarını işler. Pasif / yeniden-bağlama gereken mağaza atlanır. */
export async function syncAccountNotices(ebayAccountId: string): Promise<NoticeSyncSummary> {
  const summary: NoticeSyncSummary = { fetched: 0, created: 0, alerted: 0, skippedOld: 0 };
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { id: true, userId: true, ebayUserId: true, ebayUsername: true, marketplace: true, isActive: true, needsReauth: true },
  });
  if (!account || !account.isActive || account.needsReauth) return summary;

  const now = new Date();
  const latest = await prisma.ebayNotice.findFirst({
    where: { ebayAccountId, receivedAt: { not: null } },
    orderBy: { receivedAt: "desc" },
    select: { receivedAt: true },
  });
  const since = latest?.receivedAt
    ? new Date(latest.receivedAt.getTime() - OVERLAP_MS)
    : new Date(now.getTime() - NOTICE_FIRST_LOOKBACK_MS);

  const token = await getValidToken(ebayAccountId);
  const headers = await fetchEbayNoticeHeaders(account.marketplace, token, since, now);
  summary.fetched = headers.length;
  if (headers.length === 0) return summary;

  const known = await prisma.ebayNotice.findMany({
    where: { ebayAccountId, messageId: { in: headers.map((h) => h.messageId) } },
    select: { messageId: true },
  });
  const knownIds = new Set(known.map((k) => k.messageId));
  const fresh = headers.filter((h) => !knownIds.has(h.messageId));
  if (fresh.length === 0) return summary;

  const bodies = await fetchEbayNoticeBodies(account.marketplace, token, fresh.map((h) => h.messageId));
  for (const msg of bodies) {
    const kind = classifyNotice(msg.subject, msg.body);
    const receivedAt = msg.receivedAt ? new Date(msg.receivedAt) : null;
    // İlk kayıt "kapar" — aynı mesaj ikinci kez uyarılmaz
    const created = await prisma.ebayNotice
      .create({
        data: {
          ebayAccountId,
          messageId: msg.messageId,
          subject: msg.subject?.slice(0, 300) ?? null,
          body: msg.body,
          receivedAt: receivedAt && !Number.isNaN(receivedAt.getTime()) ? receivedAt : null,
          kind,
        },
        select: { id: true },
      })
      .catch((err: unknown) => {
        // Yalnız benzersizlik çakışması (aynı mesaj) sessiz geçilir; diğer DB hataları job loguna çıkar
        if ((err as { code?: string } | null)?.code === "P2002") return null;
        throw err;
      });
    if (!created) continue;
    summary.created++;
    if (!ALERT_KINDS.includes(kind)) continue;
    if (receivedAt && now.getTime() - receivedAt.getTime() > (kind === "restriction" ? NOTICE_RESTRICTION_ALERT_MAX_AGE_MS : NOTICE_ALERT_MAX_AGE_MS)) {
      await prisma.ebayNotice.update({ where: { id: created.id }, data: { notifiedAt: now } });
      summary.skippedOld++;
      continue;
    }

    await notifyOwner("urgent", ownerNoticeText(storeName(account), kind, msg.subject, msg.body), {
      dedupeKey: `ebay.notice.${msg.messageId}`,
      dedupeMs: OWNER_DEDUPE_MS,
    });
    await notifyUserTelegram(account.userId, customerNoticeText(storeName(account), kind, msg.subject, msg.body)).catch((err) =>
      console.warn("[ebay-notices] müşteri bildirimi gönderilemedi:", err instanceof Error ? err.message : "hata")
    );
    await prisma.ebayNotice.update({ where: { id: created.id }, data: { notifiedAt: new Date() } });
    summary.alerted++;
  }
  return summary;
}
