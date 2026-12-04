import { z } from "zod";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { COST_TRY_MAX, DIM_CM_MAX, PRODUCT_TYPE_NAME_MAX, WEIGHT_G_MAX } from "@/lib/etsy/supplier-core";

const categoryNames = ETSY_CATALOG.map((c) => c.name) as [string, ...string[]];
const num = (max: number) => z.number().positive().max(max).nullable();

/** Admin'in girdiği ürün türü değerleri (boş bırakılan alan null). */
export const productTypeValues = z.object({
  costTry: num(COST_TRY_MAX),
  weightG: z.number().int().positive().max(WEIGHT_G_MAX).nullable(),
  lengthCm: num(DIM_CM_MAX),
  widthCm: num(DIM_CM_MAX),
  heightCm: num(DIM_CM_MAX),
  active: z.boolean(),
});

export const productTypeCreate = productTypeValues.extend({
  category: z.enum(categoryNames),
  name: z.string().trim().min(2).max(PRODUCT_TYPE_NAME_MAX),
});
