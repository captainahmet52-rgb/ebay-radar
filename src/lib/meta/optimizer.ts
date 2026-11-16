// META KAMPANYA OPTİMİZASYONU (saf kurallar) — reklam harcamasını gelen siparişlerle
// karşılaştırır. Ölçü "başabaş satış başı maliyet" (breakeven CPA): reklamdan ÖNCE
// satış başına kalan kâr. Satış başına reklam maliyeti bunu geçerse her satış zarardır.
//
//   learning — karar için yeterli veri yok (harcama/tıklama tabanının altında)
//   kill     — siparişsiz harcama max(1.5× başabaş, taban) ve yeterli tıklama → durdur
//   losing   — satış var ama CPA başabaşın üstünde, harcama max(2× başabaş, taban) → durdur
//   winning  — en az 3 satış ve CPA başabaşın %70'inin altında → bütçe artırmayı öner
//   ok       — kârlı/başabaş bölgede, dokunma
//
// Otomatik İŞLEM yalnız durdurmadır (para korur); bütçe artırma yalnız ÖNERİDİR.
// Her kampanya KENDİ harcaması ve KENDİ açılışından sonraki siparişlerle değerlendirilir.
// Worker: worker/jobs/meta-poll-campaigns.ts → src/lib/meta/optimize-campaigns.ts.

export type OptVerdict = "learning" | "kill" | "losing" | "winning" | "ok";

export const KILL_SPEND_MULTIPLE = 1.5;
export const LOSING_SPEND_MULTIPLE = 2;
// Düşük marjlı üründe başabaş çok küçük olabilir — ilk satış gelmeden öldürmemek için tabanlar
export const MIN_DECISION_SPEND_USD = 20;
export const MIN_DECISION_CLICKS = 30;
export const WINNING_MIN_ORDERS = 3;
export const WINNING_CPA_RATIO = 0.7;
export const SCALE_UP_PCT = 20;
export const LOSS_GUARD_REASON = "loss_guard";

export interface OptInput {
  spendUsd: number;
  clicks: number;
  orders: number;
  /** Reklam öncesi satış başı kâr (satış fiyatı − ödeme komisyonu − ürün/kargo) */
  breakevenCpaUsd: number;
}

export interface OptResult {
  verdict: OptVerdict;
  shouldPause: boolean;
  note: string;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

export function evaluateCampaign({ spendUsd, clicks, orders, breakevenCpaUsd }: OptInput): OptResult {
  // Ürün reklamsız bile zarar ediyorsa harcanan her dolar kayıp
  if (breakevenCpaUsd <= 0) {
    return spendUsd > 0
      ? { verdict: "kill", shouldPause: true, note: "Ürün reklamsız bile kâr bırakmıyor — reklam her satışta zarar ettirir" }
      : { verdict: "learning", shouldPause: false, note: "Ürün kâr bırakmıyor — reklam açma" };
  }

  if (orders === 0) {
    const killAt = Math.max(breakevenCpaUsd * KILL_SPEND_MULTIPLE, MIN_DECISION_SPEND_USD);
    if (spendUsd >= killAt && clicks >= MIN_DECISION_CLICKS) {
      return { verdict: "kill", shouldPause: true, note: `${usd(spendUsd)} harcandı, ${clicks} tıklama, hiç satış yok — zarar koruması` };
    }
    return { verdict: "learning", shouldPause: false, note: `Veri toplanıyor (${usd(spendUsd)} harcandı, karar eşiği ${usd(killAt)})` };
  }

  const cpaUsd = spendUsd / orders;
  const losingAt = Math.max(breakevenCpaUsd * LOSING_SPEND_MULTIPLE, MIN_DECISION_SPEND_USD);
  if (cpaUsd > breakevenCpaUsd && spendUsd >= losingAt) {
    return {
      verdict: "losing",
      shouldPause: true,
      note: `Satış başı reklam ${usd(cpaUsd)}, başabaş ${usd(breakevenCpaUsd)} — her satış zarar`,
    };
  }
  if (orders >= WINNING_MIN_ORDERS && cpaUsd <= breakevenCpaUsd * WINNING_CPA_RATIO) {
    return {
      verdict: "winning",
      shouldPause: false,
      note: `Kârlı: satış başı reklam ${usd(cpaUsd)} (başabaş ${usd(breakevenCpaUsd)}) — bütçeyi %${SCALE_UP_PCT} artırmayı düşün`,
    };
  }
  return { verdict: "ok", shouldPause: false, note: `${orders} satış, satış başı reklam ${usd(cpaUsd)} (başabaş ${usd(breakevenCpaUsd)})` };
}

/** Reklam öncesi satış başı kâr = başabaş CPA (pricing.ts ile aynı ücret modeli). */
export function breakevenCpa(
  salePriceUsd: number,
  totalCostUsd: number,
  fees: { paymentFeeRate: number; paymentFixedFeeUsd: number }
): number {
  return Math.round((salePriceUsd * (1 - fees.paymentFeeRate) - totalCostUsd - fees.paymentFixedFeeUsd) * 100) / 100;
}

/**
 * Sistem bu kampanyayı zarar korumasıyla durdurmalı mı?
 * - Yalnız AKTİF kampanya, koruma açık ve veri taze ise.
 * - Daha önce korumayla durdurulup satıcı yeniden açtıysa: kararına saygı — ama koruma
 *   kalıcı kapanmaz; o andan sonra yeniden max(1.5× başabaş, taban) harcanırsa tekrar devreye girer.
 */
export function shouldAutoPause(
  result: OptResult,
  campaign: { status: string; spendUsd: number; lossGuardSpendUsd: number | null },
  opts: { autoStopEnabled: boolean; dataFresh: boolean; breakevenCpaUsd: number }
): boolean {
  if (!opts.autoStopEnabled || !opts.dataFresh || !result.shouldPause || campaign.status !== "ACTIVE") return false;
  if (campaign.lossGuardSpendUsd === null) return true;
  const graceUsd = Math.max(opts.breakevenCpaUsd * KILL_SPEND_MULTIPLE, MIN_DECISION_SPEND_USD);
  return campaign.spendUsd - campaign.lossGuardSpendUsd >= graceUsd;
}
