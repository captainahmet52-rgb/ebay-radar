import { AMAZON_LANDING } from "./amazon";
import { EBAY_LANDING } from "./ebay";
import { ETSY_LANDING } from "./etsy";
import { SHOPIFY_LANDING } from "./shopify";
import type { LandingPageContent, MarketplaceKey } from "./types";

export type { LandingPageContent, MarketplaceKey } from "./types";

/** Sıra: üst menü, alt bilgi ve sitemap bu sırayı kullanır. */
export const LANDING_PAGES: readonly LandingPageContent[] = [
  EBAY_LANDING,
  AMAZON_LANDING,
  ETSY_LANDING,
  SHOPIFY_LANDING,
];

const BY_KEY: Record<MarketplaceKey, LandingPageContent> = {
  ebay: EBAY_LANDING,
  amazon: AMAZON_LANDING,
  etsy: ETSY_LANDING,
  shopify: SHOPIFY_LANDING,
};

export function getLanding(key: MarketplaceKey): LandingPageContent {
  return BY_KEY[key];
}

export { AMAZON_LANDING, EBAY_LANDING, ETSY_LANDING, SHOPIFY_LANDING };
