import { z } from "zod";

const Item = z.object({
  itemId: z.string().regex(/^\d{9,15}$/),
  title: z.string().min(1).max(200),
  price: z.number().finite().positive().nullable(),
  sold: z.number().int().min(1),
});

const Result = z.object({
  state: z.enum(["ok", "none"]),
  total: z.number().int().min(0).nullable(),
  items: z.array(Item).max(240),
}).refine((r) => r.state === "ok" || r.items.length === 0);

export type EbaySearchResult = z.infer<typeof Result>;

export function sanitizeEbaySearch(raw: unknown): EbaySearchResult | null {
  const p = Result.safeParse(raw);
  return p.success ? p.data : null;
}
