// GET/POST /api/kaptan/expenses — Kaptan harcamaları. Operatör yalnız kendininkini görür; admin hepsini.
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";
import { createExpense, ExpenseInputSchema, KaptanExpenseError, listExpenses } from "@/lib/kaptan/expenses";
import { KaptanServerError } from "@/lib/kaptan/servers";

export const GET = requireKaptan(async (_req, { userId, role }) => NextResponse.json(await listExpenses(userId, role)));

export const POST = requireKaptan(async (req, { userId }) => {
  const parsed = ExpenseInputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    const r = await createExpense(userId, parsed.data);
    return NextResponse.json({ ok: true, id: r.id });
  } catch (e) {
    if (e instanceof KaptanExpenseError || e instanceof KaptanServerError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
