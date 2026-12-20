// eBay satış okuyucu (kind/rol "ebay_sales") sonucu: eklentiden gelen veri güvenilmez → şemayla süzülür.
// Yalnız sözleşmedeki alanlar saklanır; bilinmeyen anahtarlar (ör. alıcı kullanıcı adı) atılır.
import { z } from "zod";

export const MAX_EBAY_SALES_ROWS = 2000;

const Sale = z.object({
  /** ISO tarih-saat, UTC ("...Z"). */
  at: z.string().datetime(),
  qty: z.number().int().min(1),
  price: z.number().finite().nullable(),
  variation: z.string().max(300).nullable(),
});

const Result = z
  .object({
    state: z.enum(["ok", "none"]),
    sales: z.array(Sale).max(MAX_EBAY_SALES_ROWS),
  })
  .refine((r) => r.state === "ok" || r.sales.length === 0, { message: "none durumunda satır olamaz" });

export type EbaySalesResult = z.infer<typeof Result>;

/** Şemaya uyan sonucu (yalnız bilinen alanlarla) döndürür; uymuyorsa null. */
export function sanitizeEbaySales(raw: unknown): EbaySalesResult | null {
  const p = Result.safeParse(raw);
  return p.success ? p.data : null;
}
