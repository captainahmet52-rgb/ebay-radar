// Hesap Kalkanı — satıcı hesabı kısıtlanmadan ÖNCE yüklemeyi yavaşlat / durdur.
// SAF karar fonksiyonu (DB/ağ yok → birim testli).
//
// eBay ABD satıcı standartları (https://www.ebay.com/help/policies/selling-policies/seller-standards-policy?id=4347,
// 2026-12-12 doğrulandı) — "Below Standard" eşiği:
//   • İşlem hata oranı (transaction defect rate): işlemlerin en fazla %2'si
//     (yalnız 4'ten fazla farklı alıcıyla ilişkiliyse sayılır)
//   • Satıcı çözümü olmadan kapanan vakalar (cases closed without seller resolution):
//     en fazla 2 vaka VEYA işlemlerin %0,3'ü (hangisi yüksekse)
// Geç kargo oranı: Above Standard için eBay'in alt sınırı YOK (Top Rated ≤%3). Bu yüzden aşağıdaki
// geç-kargo ve takip-yükleme eşikleri eBay'in resmi asgarisi DEĞİL, Kalkan'ın KENDİ ihtiyat sınırıdır
// (geç kargo >%7 durdurur; takip <%90 yalnız yavaşlatır).

export type ShieldMode = "normal" | "careful" | "paused";

export interface ShieldDecision {
  mode: ShieldMode;
  reason: string;
}

export interface ShieldMetrics {
  defectRatePct?: number | null;
  defectCount?: number | null;
  casesRatePct?: number | null;
  casesCount?: number | null;
  lateShipmentRatePct?: number | null;
  lateShipmentCount?: number | null;
  trackingRatePct?: number | null;
}

/** Sınıra bu orana yaklaşınca (≥%75) "dikkatli" mod. */
export const CAREFUL_RATIO = 0.75;
/** Açık eBay vakası bu sayıya ulaşınca "dikkatli" mod. */
export const OPEN_CASES_CAREFUL = 3;

export interface RateThreshold {
  key: "defect" | "cases" | "late";
  label: string;
  /** Aşılırsa (hata/kötü yön yukarı) Below Standard riski; yüzde. */
  limitPct: number;
  /** Aşım sayılması için asgari vaka sayısı (eBay: ≤2 vaka / ≤4 alıcı serbest). */
  minCountToTrip: number;
  /** true: eBay resmi alt sınırı; false: Kalkan'ın kendi ihtiyat sınırı. */
  official: boolean;
}

export const RATE_THRESHOLDS: readonly RateThreshold[] = [
  { key: "defect", label: "İşlem hata oranı", limitPct: 2, minCountToTrip: 4, official: true },
  { key: "cases", label: "Çözümsüz kapanan vaka oranı", limitPct: 0.3, minCountToTrip: 2, official: true },
  { key: "late", label: "Geç kargo oranı", limitPct: 7, minCountToTrip: 0, official: false },
];
/** Takip numarası zamanında yüklenme oranı bunun ALTINDA ise yükleme yavaşlar (asla durdurmaz). */
export const TRACKING_MIN_PCT = 90;

function pickRate(m: ShieldMetrics, key: RateThreshold["key"]): { pct: number | null; count: number | null } {
  if (key === "defect") return { pct: m.defectRatePct ?? null, count: m.defectCount ?? null };
  if (key === "cases") return { pct: m.casesRatePct ?? null, count: m.casesCount ?? null };
  return { pct: m.lateShipmentRatePct ?? null, count: m.lateShipmentCount ?? null };
}

export function formatPct(n: number): string {
  return `%${(Math.round(n * 100) / 100).toString().replace(".", ",")}`;
}

export function decideShield(
  sellerLevel: string | null,
  metrics: ShieldMetrics,
  openCasesCount?: number | null
): ShieldDecision {
  if (sellerLevel === "BELOW_STANDARD") {
    return {
      mode: "paused",
      reason: "eBay satıcı seviyen Below Standard — hesabın kısıtlanmaması için yükleme durduruldu.",
    };
  }

  const tripped: string[] = [];
  const near: string[] = [];
  for (const t of RATE_THRESHOLDS) {
    const { pct, count } = pickRate(metrics, t.key);
    if (pct === null) continue;
    const enoughCases = count === null || count > t.minCountToTrip;
    if (pct > t.limitPct && enoughCases) {
      tripped.push(`${t.label} ${formatPct(pct)} (sınır ${formatPct(t.limitPct)})`);
    } else if (pct >= t.limitPct * CAREFUL_RATIO && pct > 0) {
      near.push(`${t.label} ${formatPct(pct)} (sınır ${formatPct(t.limitPct)})`);
    }
  }

  if (tripped.length > 0) {
    return { mode: "paused", reason: `Sınır aşıldı: ${tripped.join("; ")}. Yükleme durduruldu.` };
  }

  const tracking = metrics.trackingRatePct ?? null;
  if (tracking !== null && tracking < TRACKING_MIN_PCT) {
    near.push(`Takip numarası zamanında yükleme ${formatPct(tracking)} (hedef ≥${formatPct(TRACKING_MIN_PCT)})`);
  }
  if (openCasesCount !== null && openCasesCount !== undefined && openCasesCount >= OPEN_CASES_CAREFUL) {
    near.push(`${openCasesCount} açık eBay vakası var`);
  }

  if (near.length > 0) {
    return { mode: "careful", reason: `Sınıra yaklaşıldı: ${near.join("; ")}. Yükleme yarıya indirildi.` };
  }
  if (sellerLevel === null && Object.values(metrics).every((v) => v === null || v === undefined)) {
    return { mode: "normal", reason: "Henüz satıcı verisi yok — kalkan normal modda." };
  }
  return { mode: "normal", reason: "Tüm metrikler eBay sınırlarının güvenli tarafında." };
}

/** Telegram mesajı (düz metin). Yalnız mod DEĞİŞİNCE gönderilir (çağıran kontrol eder). */
export function shieldMessage(storeName: string, from: string, to: ShieldDecision): string {
  const head =
    to.mode === "paused"
      ? "Hesap Kalkanı: yükleme DURDURULDU"
      : to.mode === "careful"
        ? "Hesap Kalkanı: yükleme YARIYA indirildi"
        : "Hesap Kalkanı: normale döndü";
  return `${head}\nMağaza: ${storeName}\nÖnceki mod: ${from} → ${to.mode}\n${to.reason}`;
}
