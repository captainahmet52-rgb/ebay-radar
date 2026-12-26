import { z } from "zod";

export type MarginTier = { upTo: number | null; marginPct: number };

export const marginTiersSchema = z.array(z.object({
  upTo: z.number().positive().nullable(),
  marginPct: z.number().min(1).max(60),
})).min(1).max(5).superRefine((tiers, ctx) => {
  tiers.forEach((tier, index) => {
    if (index === tiers.length - 1 && tier.upTo !== null) ctx.addIssue({ code: "custom", message: "Son kademe sınırsız olmalı." });
    if (index < tiers.length - 1 && tier.upTo === null) ctx.addIssue({ code: "custom", message: "Yalnız son kademe sınırsız olabilir." });
    if (index > 0 && tier.upTo !== null && tiers[index - 1].upTo !== null && tier.upTo <= tiers[index - 1].upTo!) ctx.addIssue({ code: "custom", message: "Kademeler artan olmalı." });
  });
});

export function parseMarginTiers(v: unknown): MarginTier[] | null {
  const result = marginTiersSchema.safeParse(v);
  return result.success ? result.data : null;
}

export function resolveMarginPct(settings: { uploadProfitMarginPct?: number | null; uploadMarginTiers?: unknown } | null | undefined, amazonCost: number | null): number | null {
  if (!settings) return null;
  const tiers = parseMarginTiers(settings.uploadMarginTiers);
  if (tiers && amazonCost !== null && Number.isFinite(amazonCost) && amazonCost >= 0) {
    return tiers.find((tier) => tier.upTo === null || amazonCost <= tier.upTo)?.marginPct ?? null;
  }
  return settings.uploadProfitMarginPct != null && settings.uploadProfitMarginPct > 0 ? settings.uploadProfitMarginPct : null;
}

export function resolveMarginRate(args: {
  listingMarginPct?: number | null;
  settings: { uploadProfitMarginPct?: number | null; uploadMarginTiers?: unknown } | null | undefined;
  amazonCost: number | null;
  fallbackRate: number;
}): number {
  if (args.listingMarginPct != null && args.listingMarginPct > 0) return args.listingMarginPct / 100;
  const marginPct = resolveMarginPct(args.settings, args.amazonCost);
  return marginPct != null && marginPct > 0 ? marginPct / 100 : args.fallbackRate;
}
