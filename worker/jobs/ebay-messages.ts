// ebay-messages worker — her 15 dk: aktif eBay mağazalarının cevaplanmamış alıcı
// sorularını işler (otomatik cevap / Telegram'a yönlendirme). Mağazalar SIRAYLA
// işlenir (Trading API kotası + AI maliyeti kontrollü); bir mağazanın hatası
// diğerlerini durdurmaz. Ayrıntı: src/lib/ebay/buyer-messages.ts
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { syncAccountMessages } from "@/lib/ebay/buyer-messages";
import type { EbayMessagesJobData } from "@/lib/queues";

async function processEbayMessages(job: Job<EbayMessagesJobData>): Promise<void> {
  // Otomatik cevap açık YA DA Telegram bağlı kullanıcıların aktif mağazaları
  const accounts = await prisma.ebayAccount.findMany({
    where: {
      isActive: true,
      user: { OR: [{ ebayAutoReplyEnabled: true }, { telegramChatId: { not: null } }] },
    },
    select: { id: true, ebayUserId: true },
    take: 500,
  });
  let replied = 0;
  let escalated = 0;
  for (const acc of accounts) {
    try {
      const s = await syncAccountMessages(acc.id);
      replied += s.replied;
      escalated += s.escalated;
      if (s.fetched) await job.log(`${acc.ebayUserId}: ${s.fetched} mesaj, ${s.replied} cevap, ${s.escalated} insana, ${s.failed} hata`);
    } catch (err) {
      await job.log(`${acc.ebayUserId}: mesajlar alınamadı — ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await job.log(`Bitti: ${accounts.length} mağaza, ${replied} otomatik cevap, ${escalated} Telegram'a`);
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
