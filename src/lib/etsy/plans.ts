/** Etsy paketleri mağaza başına, USD ve 30 günlük dönem içindir. */
export const ETSY_PLANS = {
  atolye: { id: "atolye", name: "Atölye", priceUsd: 49.9, productLimit: 60, intervalHours: 12 },
  vitrin: { id: "vitrin", name: "Vitrin", priceUsd: 69.9, productLimit: 120, intervalHours: 6 },
  zirve: { id: "zirve", name: "Zirve", priceUsd: 99.9, productLimit: 180, intervalHours: 4 },
  fabrika: { id: "fabrika", name: "Fabrika", priceUsd: 159.9, productLimit: 360, intervalHours: 2 },
} as const;

export type EtsyPlanId = keyof typeof ETSY_PLANS;
export const ETSY_PLAN_IDS = Object.keys(ETSY_PLANS) as EtsyPlanId[];
export const ETSY_PLAN_LIST = ETSY_PLAN_IDS.map((id) => ETSY_PLANS[id]);
export const ETSY_EXTRA_IMAGES_USD = 20;
export const ETSY_BASE_IMAGE_COUNT = 5;
export const ETSY_EXTRA_IMAGE_COUNT = 10;

export function etsyPlan(id: string) {
  return ETSY_PLANS[id as EtsyPlanId] ?? null;
}

export function etsyImageCount(extraImages: boolean): 5 | 10 {
  return extraImages ? ETSY_EXTRA_IMAGE_COUNT : ETSY_BASE_IMAGE_COUNT;
}

export function etsyMonthlyPrice(plan: EtsyPlanId, extraImages: boolean): number {
  return ETSY_PLANS[plan].priceUsd + (extraImages ? ETSY_EXTRA_IMAGES_USD : 0);
}
