// Satıcı standartlarını çeker → Hesap Kalkanı modunu karara bağlar → DB'ye yazar →
// mod DEĞİŞTİYSE mağaza sahibine TEK Telegram mesajı gönderir (aynı mod tekrar bildirilmez).

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";
import { getSellerStandardsProfile } from "@/lib/ebay/analytics";
import { notifyUserTelegram } from "@/lib/telegram";
import { decideShield, shieldMessage, type ShieldDecision } from "@/lib/listing-health/shield";

export interface ShieldAccount {
  id: string;
  userId: string;
  ebayUserId: string;
  ebayUsername?: string | null;
  marketplace: string;
  shieldMode: string;
}

export interface ShieldSyncResult {
  ok: boolean;
  scopeMissing?: boolean;
  error?: string;
  decision?: ShieldDecision;
  changed?: boolean;
}

export async function refreshShield(account: ShieldAccount, now: Date = new Date()): Promise<ShieldSyncResult> {
  const std = await getSellerStandardsProfile(account.id, account.marketplace);
  if (!std.ok || !std.data) {
    return { ok: false, scopeMissing: std.scopeMissing, error: std.error };
  }

  // Açık vakalar (varsa) — vakalar henüz senkronlanmadıysa sayıma katılmaz
  const acc = await prisma.ebayAccount.findUnique({ where: { id: account.id }, select: { casesSyncedAt: true } });
  const openCases = acc?.casesSyncedAt
    ? await prisma.ebayCase.count({ where: { ebayAccountId: account.id, closedAt: null } })
    : null;

  const decision = decideShield(std.data.level, std.data.metrics, openCases);
  const changed = decision.mode !== account.shieldMode;

  await prisma.ebayAccount.update({
    where: { id: account.id },
    data: {
      sellerLevel: std.data.level,
      healthMetrics: std.data.metrics as unknown as Prisma.InputJsonValue,
      healthCheckedAt: now,
      shieldMode: decision.mode,
      shieldReason: decision.reason,
    },
  });

  // Tek bildirim: yalnız mod değişince (günlük tekrar YOK)
  if (changed) {
    await notifyUserTelegram(account.userId, shieldMessage(storeName(account), account.shieldMode, decision)).catch(
      () => false
    );
  }
  return { ok: true, decision, changed };
}
