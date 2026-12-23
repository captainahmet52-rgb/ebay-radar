import { z } from "zod";

export const EtsyProductListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  filter: z.enum(["all", "waiting", "uploaded", "failed"]).default("all"),
  query: z.string().trim().max(100).default(""),
});

export const EtsyProductBulkDeleteSchema = z.union([
  z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }).strict(),
  z.object({
    all: z.literal(true),
    filter: z.enum(["all", "waiting", "uploaded", "failed"]),
    query: z.string().trim().max(100),
  }).strict(),
]);

export const ETSY_PRODUCT_PAGE_SIZE = 24;
