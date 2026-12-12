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
