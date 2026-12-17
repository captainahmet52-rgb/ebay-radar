import { z } from "zod";

export const EtsyProductListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  filter: z.enum(["all", "waiting", "uploaded", "failed"]).default("all"),
  query: z.string().trim().max(100).default(""),
});

export const ETSY_PRODUCT_PAGE_SIZE = 24;
