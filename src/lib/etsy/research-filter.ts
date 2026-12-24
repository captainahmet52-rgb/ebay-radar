import type { RadarMatchItem } from "@/types/etsy-radar";

export type ResearchSort = "order" | "sold" | "cheap" | "expensive";

export interface ResearchFilters {
  unsentOnly: boolean;
  safeOnly: boolean;
  minSold: number;
  minUsd: string;
  maxUsd: string;
  sort: ResearchSort;
  reviewed: boolean;
  photoReviewed: boolean;
  minRating: number;
  minReviews: number;
}

export const DEFAULT_FILTERS: ResearchFilters = { unsentOnly: false, safeOnly: false, minSold: 0, minUsd: "", maxUsd: "", sort: "order", reviewed: false, photoReviewed: false, minRating: 0, minReviews: 0 };

export const usesReviews = (filters: ResearchFilters) =>
  filters.reviewed || filters.photoReviewed || filters.minRating > 0 || filters.minReviews > 0;

// Yorum süzgeci açıkken yorumu getirilmemiş ürün gizlenir.
function passesReviews(item: RadarMatchItem, filters: ResearchFilters) {
  if (!usesReviews(filters)) return true;
  const review = item.review;
  if (review?.status !== "done") return false;
  if (filters.reviewed && !review.reviewCount) return false;
  if (filters.photoReviewed && !review.photoReviewCount) return false;
  return (review.rating ?? 0) >= filters.minRating && (review.reviewCount ?? 0) >= filters.minReviews;
}

// Bilinmeyen değer her sıralamada sona düşer.
const compare = (a: number | null | undefined, b: number | null | undefined, direction: 1 | -1) =>
  a == null || b == null ? Number(a == null) - Number(b == null) : (a - b) * direction;

export function filterItems(items: RadarMatchItem[], filters: ResearchFilters): RadarMatchItem[] {
  const min = filters.minUsd === "" ? null : Number(filters.minUsd);
  const max = filters.maxUsd === "" ? null : Number(filters.maxUsd);
  const kept = items.filter((item) => {
    const price = item.priceUsd ?? null;
    if (!passesReviews(item, filters)) return false;
    if (filters.unsentOnly && item.sent) return false;
    if (filters.safeOnly && item.risk) return false;
    if (filters.minSold && (item.soldCount === null || item.soldCount < filters.minSold)) return false;
    if ((min !== null || max !== null) && price === null) return false;
    return (min === null || price! >= min) && (max === null || price! <= max);
  });
  if (filters.sort === "sold") return kept.sort((a, b) => compare(a.soldCount, b.soldCount, -1));
  if (filters.sort === "cheap") return kept.sort((a, b) => compare(a.priceUsd, b.priceUsd, 1));
  if (filters.sort === "expensive") return kept.sort((a, b) => compare(a.priceUsd, b.priceUsd, -1));
  return kept;
}
