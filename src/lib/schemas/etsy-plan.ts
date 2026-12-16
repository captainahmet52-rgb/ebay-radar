import { z } from "zod";
import { ETSY_PLAN_IDS } from "@/lib/etsy/plans";

export const EtsyStorePlanSchema = z.object({
  paymentStatus: z.enum(["paid", "pending"]),
  plan: z.enum(ETSY_PLAN_IDS as ["atolye", "vitrin", "zirve"]),
  extraImages: z.boolean(),
  planExpiresAt: z.string().datetime().nullable().optional(),
  automationActive: z.boolean(),
});
