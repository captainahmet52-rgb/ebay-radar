import { z } from "zod";

export const etsyCatalogPricingSchema = z.object({
  category: z.string().min(1),
  subCategory: z.string().min(1),
  priceTry: z.number().positive().finite().nullable(),
  priceUsd: z.number().positive().finite().nullable(),
  costUsd: z.number().nonnegative().finite().nullable().optional(),
  shippingUsd: z.number().nonnegative().finite().nullable().optional(),
});
