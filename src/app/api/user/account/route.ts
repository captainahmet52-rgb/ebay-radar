// Hesabımı sil: GET engelleri gösterir, DELETE şifreyle kalıcı siler.
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteAccount, deletionStatus } from "@/lib/account-deletion";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { rateLimitAsync } from "@/lib/rate-limit";
import { LEGAL } from "@/lib/site";

const Body = z.object({ password: z.string().min(1).max(200) });
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export const GET = requireAuth(async (_req, { userId }) => {
  const status = await deletionStatus(userId);
  return status ? NextResponse.json({ data: status }) : fail("Hesap bulunamadı", 404);
});

export const DELETE = requireAuth(async (req, { userId }) => {
  const limit = await rateLimitAsync(`delete-account:${userId}`);
  if (!limit.allowed) return fail("Çok fazla deneme. 15 dakika sonra tekrar dene.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Şifreni yaz", 400);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) return fail("Hesap bulunamadı", 404);
  if (!(await bcrypt.compare(parsed.data.password, user.passwordHash))) return fail("Şifre yanlış", 403);

  const status = await deletionStatus(userId);
  if (!status) return fail("Hesap bulunamadı", 404);
  if (status.staff) return fail(`Ekip ve partner hesapları buradan silinmez. ${LEGAL.supportEmail} adresine yaz.`, 409);
  if (status.openOrders > 0) return fail(`Kargolanmamış ${status.openOrders} siparişin var. Önce onları tamamla ya da iptal et.`, 409);

  try {
    await deleteAccount(userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[account-deletion] silinemedi:", err instanceof Error ? err.message : "hata");
    return fail(`Hesap silinemedi. Tekrar dene ya da ${LEGAL.supportEmail} adresine yaz.`, 500);
  }
});
