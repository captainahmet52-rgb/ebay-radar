// ebay-messages worker — her 15 dk: aktif eBay mağazalarının cevaplanmamış alıcı
// sorularını işler (otomatik cevap / Telegram'a yönlendirme). Mağazalar SIRAYLA
// işlenir (Trading API kotası + AI maliyeti kontrollü); bir mağazanın hatası
// diğerlerini durdurmaz. Ayrıntı: src/lib/ebay/buyer-messages.ts
// Ardından "ürün gelmedi" (INR) vakaları: src/lib/delivery-photo/inquiries.ts
// Ayrıca eBay'in KENDİ mesajları (kısıtlama/limit/politika): src/lib/ebay/notices.ts — hata mesaj akışını bozmaz.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { syncAccountMessages } from "@/lib/ebay/buyer-messages";
import { syncAccountNotices } from "@/lib/ebay/notices";
import { syncAccountInquiries } from "@/lib/delivery-photo/inquiries";
import { sendAllOrderMessages } from "@/lib/ebay/order-messages";
import type { EbayMessagesJobData } from "@/lib/queues";
import { storeName } from "@/lib/store-name";

async function processEbayMessages(job: Job<EbayMessagesJobData>): Promise<void> {
  // Otomatik cevap açık YA DA Telegram bağlı kullanıcıların aktif mağazaları
  const accounts = await prisma.ebayAccount.findMany({
    where: {
      isActive: true,
      user: { OR: [{ ebayAutoReplyEnabled: true }, { telegramChatId: { not: null } }] },
    },
    select: { id: true, ebayUserId: true, ebayUsername: true },
    take: 500,
  });
  let replied = 0;
  let escalated = 0;
  for (const acc of accounts) {
    try {
      const s = await syncAccountMessages(acc.id);
      replied += s.replied;
      escalated += s.escalated;
      if (s.fetched) await job.log(`${storeName(acc)}: ${s.fetched} mesaj, ${s.replied} cevap, ${s.escalated} insana, ${s.failed} hata`);
    } catch (err) {
      await job.log(`${storeName(acc)}: mesajlar alınamadı — ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await job.log(`Bitti: ${accounts.length} mağaza, ${replied} otomatik cevap, ${escalated} Telegram'a`);

  // "Ürün gelmedi" vakaları: TÜM aktif mağazalar (yapay zekâ yok, kalıp cevap + teslim fotoğrafı)
  const all = await prisma.ebayAccount.findMany({
    where: { isActive: true },
    select: { id: true, ebayUserId: true, ebayUsername: true },
    take: 500,
  });
  for (const acc of all) {
    // eBay'in kendi bildirimleri: tüm aktif mağazalar (pasif/needsReauth syncAccountNotices'ta elenir)
    try {
      const n = await syncAccountNotices(acc.id);
      if (n.created) await job.log(`${storeName(acc)}: ${n.created} eBay bildirimi, ${n.alerted} uyarı, ${n.skippedOld} eski atlandı`);
    } catch (err) {
      console.warn(`[ebay-messages] ${storeName(acc)}: eBay bildirimleri alınamadı —`, err instanceof Error ? err.message : "hata");
      await job.log(`${storeName(acc)}: eBay bildirimleri alınamadı — ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const s = await syncAccountInquiries(acc.id);
      if (s.found) await job.log(`${storeName(acc)}: ${s.found} vaka, ${s.answered} cevaplandı, ${s.escalated} insana`);
    } catch (err) {
      await job.log(`${storeName(acc)}: vakalar alınamadı — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Alıcıya otomatik sipariş mesajları (teşekkür / kargo / teslim) — kullanıcı açtıysa
  try {
    await sendAllOrderMessages((line) => job.log(line));
  } catch (err) {
    console.warn("[ebay-messages] sipariş mesajları:", err instanceof Error ? err.name : "hata");
  }
}

export function createEbayMessagesWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EbayMessagesJobData>("ebay-messages", processEbayMessages, {
    connection,
    concurrency: 1,
  });
  worker.on("failed", (job, err) => console.error(`[ebay-messages] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[ebay-messages] worker hatası:", err));
  return worker;
}
