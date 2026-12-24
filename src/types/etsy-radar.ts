export type RadarTab = "products" | "shops";
export type RadarProductSort = "bestseller" | "searches" | "reviews" | "newest" | "rising";
export type RadarShopSort = "daily" | "total" | "newest";

export interface RadarProduct {
  listingId: string; title: string; price: number | null; currency: string | null;
  imageUrl: string | null; shopName: string; category: string; subCategory: string;
  rating: number | null; reviewCount: number | null; bestseller: boolean;
  popular: boolean; isAd: boolean; searchCount: number;
}
export interface RadarShop {
  shopName: string; location: string | null; openedYear: number | null;
  totalSales: number | null; dailySales: number | null; yearSales: number | null; rating: number | null;
  reviewCount: number | null; discoveredAt: string; youngFast: boolean;
  products: { listingId: string; title: string; imageUrl: string }[];
}
export interface RadarSummary {
  categories: { name: string; productCount: number }[]; products: number;
  bestsellers: number; shops: number; youngFastShops: number; updatedAt: string | null;
}
export interface RadarResponse {
  summary: RadarSummary; tab: RadarTab; products: RadarProduct[]; shops: RadarShop[];
  total: number; page: number; pageSize: number;
}
export interface RadarMatchItem {
  productId: string; title: string; imageUrl: string | null; price: number | null;
  currency: string | null; soldCount: number | null; risk: string | null;
}
export interface RadarMatch {
  listingId: string; query: string; status: "pending" | "done" | "failed";
  requestedAt: string; items: RadarMatchItem[];
}
