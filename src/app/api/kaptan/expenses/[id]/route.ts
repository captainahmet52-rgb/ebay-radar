// PATCH /api/kaptan/expenses/[id] — yalnız admin: iade bekleyen harcamayı "iade edildi" / "reddedildi" yapar.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireKaptan } from "@/lib/kaptan/access";
import { decideExpense, KaptanExpenseError } from "@/lib/kaptan/expenses";

const Body = z.object({ decision: z.enum(["refunded", "rejected"]) });

export const PATCH = requireKaptan(async (req, { params, role }) => {
  if (role !== "admin") return NextResponse.json({ error: "Harcamayı yalnız yönetici karara bağlar" }, { status: 403 });
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    await decideExpense(id, parsed.data.decision);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof KaptanExpenseError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
