// Admin: yanlış girilen komisyonu iptal et (yalnız bekleyen/çekime bağlanmamış olanlar).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { voidCommission } from "@/lib/partner/commission";
import { failure, zodMessage } from "@/lib/partner/http";

const PatchSchema = z.object({ id: z.string().min(1), action: z.literal("void") });

export const PATCH = requireAdmin(async (req) => {
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    await voidCommission(parsed.data.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failure("admin partner-commissions PATCH", err);
  }
});
