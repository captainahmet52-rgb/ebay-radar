// /api/admin/operators — Kaptan (operatör) hesapları: listele, ekle (e-posta), çıkar.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { listOperators, makeOperator, removeOperator } from "@/lib/kaptan/access";

export const GET = requireAdmin(async () => {
  const ops = await listOperators();
  return NextResponse.json({ operators: ops.map((o) => ({ id: o.id, email: o.email, telegram: Boolean(o.telegramChatId), createdAt: o.createdAt })) });
});

export const POST = requireAdmin(async (req) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçerli bir e-posta gir" }, { status: 400 });
  try {
    await makeOperator(parsed.data.email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Eklenemedi" }, { status: 400 });
  }
});

export const DELETE = requireAdmin(async (req) => {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id gerekli" }, { status: 400 });
  await removeOperator(id);
  return NextResponse.json({ ok: true });
});
