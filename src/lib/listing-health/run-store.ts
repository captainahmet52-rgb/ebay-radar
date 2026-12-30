// Bir mağazanın günlük sağlık turu: Kalkan → trafik → İlan Doktoru → Rotasyon.
// Hiçbir adım exception fırlatmaz (bir mağazanın hatası diğerlerini durdurmaz); sonuç özeti döner.

import { prisma } from "@/lib/prisma";
import { OAUTH_SCOPE_VERSION } from "@/lib/ebay/oauth";
import { refreshShield } from "@/lib/listing-health/shield-sync";
import { refreshStoreTraffic } from "@/lib/listing-health/traffic-sync";
import { runDoctor, type AiBudget } from "@/lib/listing-health/doctor-run";
import { runRotation } from "@/lib/listing-health/rotation-run";

export interface StoreRunSummary {
  accountId: string;
  skipped?: string;
  shield?: string;
  trafficUpdated: number;
  trafficError?: string;
  doctor?: { scanned: number; seo: number; price: number; blocked: number; failed: number };
  rotation?: { ended: number; message: string };
  message: string;
}

export const RECONNECT_MESSAGE = "Hesap Kalkanı için mağazayı yeniden bağla (Bağlantıyı Yenile).";

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 200);
}

export async function runStoreHealth(accountId: string, budget: AiBudget, now: Date = new Date()): Promise<StoreRunSummary> {
  const base: StoreRunSummary = { accountId, trafficUpdated: 0, message: "" };
  try {
    const acc = await prisma.ebayAccount.findUnique({
      where: { id: accountId },
      select: {
        id: true, userId: true, ebayUserId: true, ebayUsername: true, marketplace: true, isActive: true, oauthScopeVersion: true,
        sellingLimitQty: true, sellingLimitAmount: true, rotationPerDay: true, rotationMinAgeDays: true, shieldMode: true,
      },
    });
    if (!acc || !acc.isActive) return { ...base, skipped: "mağaza aktif değil", message: "Mağaza aktif değil." };
    if (acc.oauthScopeVersion < OAUTH_SCOPE_VERSION) {
      await prisma.ebayAccount.update({
        where: { id: acc.id },
        data: { rotationLastRunAt: now, rotationLastResult: RECONNECT_MESSAGE },
      });
      return { ...base, skipped: "kapsam sürümü eski", message: RECONNECT_MESSAGE };
    }

    // 1) Kalkan (hata olsa da devam; eski mod korunur)
    let shieldMode = acc.shieldMode;
    const shield = await refreshShield(acc, now);
    if (shield.ok && shield.decision) {
      shieldMode = shield.decision.mode;
      base.shield = shield.decision.mode;
    } else if (shield.scopeMissing) {
      await prisma.ebayAccount.update({ where: { id: acc.id }, data: { oauthScopeVersion: 1 } });
      await prisma.ebayAccount.update({
        where: { id: acc.id },
        data: { rotationLastRunAt: now, rotationLastResult: RECONNECT_MESSAGE },
      });
      return { ...base, skipped: "analytics izni yok", message: RECONNECT_MESSAGE };
    }

    // 2) Trafik
    const traffic = await refreshStoreTraffic(acc, now);
    base.trafficUpdated = traffic.updated;
    if (traffic.error) {
      base.trafficError = traffic.error;
      if (traffic.scopeMissing) {
        await prisma.ebayAccount.update({ where: { id: acc.id }, data: { oauthScopeVersion: 1 } });
      }
    }

    // 3) Doktor + 4) Rotasyon — yalnız taze trafik varsa (yarım veriyle tedavi/kapatma YOK)
    let message: string;
    if (traffic.error) {
      message = `Trafik verisi alınamadı (${traffic.error.slice(0, 80)}); tedavi ve rotasyon atlandı.`;
    } else {
      const doctor = await runDoctor(acc, budget, now);
      base.doctor = {
        scanned: doctor.scanned, seo: doctor.seo, price: doctor.price, blocked: doctor.blocked, failed: doctor.failed,
      };
      const rot = await runRotation({ ...acc, shieldMode }, doctor.candidates, now);
      base.rotation = { ended: rot.ended, message: rot.message };
      message =
        `Tedavi: ${doctor.seo} başlık, ${doctor.price} fiyat. ` +
        `${rot.message}` +
        (doctor.waitingForQuota > 0 ? ` (${doctor.waitingForQuota} ilan günlük kota nedeniyle yarına kaldı)` : "");
    }

    await prisma.ebayAccount.update({
      where: { id: acc.id },
      data: { rotationLastRunAt: now, rotationLastResult: message.slice(0, 500) },
    });
    return { ...base, message };
  } catch (err) {
    console.error(`[listing-health] mağaza ${accountId} hatası:`, errText(err));
    return { ...base, message: `Hata: ${errText(err)}` };
  }
}
