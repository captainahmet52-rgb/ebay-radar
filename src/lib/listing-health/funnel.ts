// Huni hesapları (saf): Gösterim → Görüntülenme → Satış.

export interface Funnel {
  impressions: number;
  views: number;
  sales: number;
  /** Tıklama oranı (%): görüntülenme / gösterim. */
  ctrPct: number | null;
  /** Dönüşüm (%): satış / görüntülenme. */
  conversionPct: number | null;
}

function ratioPct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 10000) / 100;
}

export function buildFunnel(t: { impressions: number; views: number; sales: number }): Funnel {
  return {
    impressions: t.impressions,
    views: t.views,
    sales: t.sales,
    ctrPct: ratioPct(t.views, t.impressions),
    conversionPct: ratioPct(t.sales, t.views),
  };
}

export const FUNNEL_HINT =
  "Gösterim düşükse ilan aramaya girmiyor (başlık/özellik); gösterim var tıklama yoksa görsel/fiyat; tıklama var satış yoksa fiyat/kargo süresi.";

/** Mağazanın hiç trafik verisi yoksa, kayıtlı bilgiden okunan sebep. */
export function trafficMissingReason(
  a: { isActive: boolean; oauthScopeVersion: number; rotationLastRunAt: Date | null; rotationLastResult: string | null },
  requiredScope: number
): string {
  if (!a.isActive) return "mağaza aktif değil";
  if (a.oauthScopeVersion < requiredScope) return "eBay izni eksik, mağazayı yeniden bağla (Bağlantıyı Yenile)";
  if (!a.rotationLastRunAt) return "tamamlanmış tarama kaydı yok";
  if (a.rotationLastResult?.startsWith("Trafik verisi alınamadı")) return "son turda eBay trafik raporu alınamadı";
  return "son taramada bu ilanlar için veri yazılmadı";
}
