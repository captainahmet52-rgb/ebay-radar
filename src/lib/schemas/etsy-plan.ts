import { z } from "zod";
import { ETSY_PLAN_IDS, type EtsyPlanId } from "@/lib/etsy/plans";

export const EtsyStorePlanSchema = z.object({
  paymentStatus: z.enum(["paid", "pending"]),
  plan: z.enum(ETSY_PLAN_IDS as [EtsyPlanId, ...EtsyPlanId[]]),
  extraImages: z.boolean(),
  planExpiresAt: z.string().datetime().nullable().optional(),
  /** Legacy field; production is derived from paymentStatus on the server. */
  automationActive: z.boolean().optional(),
});
