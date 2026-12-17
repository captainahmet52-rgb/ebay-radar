import { z } from "zod";
import { isValidCatalogPair } from "@/lib/etsy-catalog";

export const EtsyReferenceSchema = z.object({
  category: z.string().min(1),
  subCategory: z.string().min(1),
}).refine((value) => isValidCatalogPair(value.category, value.subCategory), {
  message: "Geçersiz katalog ürünü",
});

export const ETSY_REFERENCE_MAX_BYTES = 15 * 1024 * 1024;
