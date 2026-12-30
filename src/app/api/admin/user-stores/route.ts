import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { ADMIN_DURATIONS, adminPaidUntil } from "@/lib/store-access";
import { getPlan, PLANS, type PlanId } from "@/lib/plans";
import { z } from "zod";
import { resumeAfterActivation } from "@/lib/ebay/reauth-requeue";
import { defaultPaymentUsd, recordStorePaymentCommission } from "@/lib/partner/commission";

// Admin bir plan seçmezse (ör. eski istemci) geriye dönük varsayılan — en üst limit.
const DEFAULT_COMP_PLAN: PlanId = "enterprise";
const PLAN_IDS = Object.keys(PLANS) as [PlanId, ...PlanId[]];

/**
 * GET /api/admin/user-stores
 * Tüm kullanıcıların bağlı eBay mağazalarını listeler (admin görünümü).
 * Token alanları ASLA döndürülmez.
 */
export const GET = requireAdmin(async () => {
  const accounts = await prisma.ebayAccount.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      ebayUserId: true,
      ebayUsername: true,
      marketplace: true,
      isActive: true,
      activatedAt: true,
      trialEndsAt: true,
      paidUntil: true,
      createdAt: true,
      plan: true,
      productLimit: true,
      depotSource: true,
      needsReauth: true,
      reauthSince: true,
      user: {
        select: {
          id: true,
          email: true,
          plan: true,
          referredBy: { select: { email: true, partnerDiscountPct: true, isAffiliate: true } },
        },
      },
    },
  });
  return NextResponse.json({ data: accounts });
});

const patchSchema = z.object({
  accountId: z.string().min(1),
  isActive: z.boolean(),
  // Admin IBAN/manuel ödeme aldığı müşteriye hangi paketi vereceğini seçer —
  // boş bırakılırsa (eski istemci) en üst pakete düşülür (patron yetkisi).
  plan: z.enum(PLAN_IDS).optional(),
  // Erişim süresi (gün) veya "comp" (süresiz hediye). Gönderilmezse (ör. sadece
  // paket değişikliği) mevcut geçerli bitiş korunur; yoksa 30 gün verilir.
  duration: z.enum(ADMIN_DURATIONS).optional(),
  // Müşteriden gerçekte alınan tutar ($). Boşsa paket fiyatı (partner indirimi düşülerek) kullanılır.
  paidAmountUsd: z.number().min(0).max(100000).optional(),
});

/**
 * PATCH /api/admin/user-stores
 * Admin override: herhangi bir kullanıcının mağazasını ödemesiz aktif/pasif yapar
 * VE mağazanın paketini (ürün limitini) belirler — kullanıcı IBAN'dan ödeme
 * yaptıysa admin burada hangi pakete karşılık geldiğini seçer.
 * Plan limiti KONTROL EDİLMEZ — patron yetkisi.
 */
export const PATCH = requireAdmin(async (req) => {
  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz veri", details: parsed.error.flatten() }, { status: 400 });
  }

  const { accountId, isActive, plan, duration, paidAmountUsd } = parsed.data;
  const account = await prisma.ebayAccount.findUnique({
    where: { id: accountId },
    select: {
      id: true,
      isActive: true,
      needsReauth: true,
      paidUntil: true,
      userId: true,
      ebayUserId: true,
      user: { select: { referredBy: { select: { partnerDiscountPct: true } } } },
    },
  });
  if (!account) {
    return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
  }

  const resolvedPlan = plan ?? DEFAULT_COMP_PLAN;

  // Admin aktivasyonu = manuel ödeme (IBAN vb.) karşılığı SÜRELİ erişim; süresi
  // dolunca freeze-stores worker'ı dondurur. "comp" seçilirse süresiz hediye.
  // Pasifleştirince temizlenir. PAKET = MAĞAZA: paket + ürün limiti burada yazılır.
  await prisma.ebayAccount.update({
    where: { id: accountId },
    data: {
      isActive,
      activatedAt: isActive ? new Date() : null,
      paidUntil: isActive ? adminPaidUntil(account.paidUntil, duration) : null,
      ...(isActive
        ? { plan: resolvedPlan, productLimit: getPlan(resolvedPlan)?.productLimit ?? 10000 }
        : {}),
    },
  });

  // Kapalıyken açıldıysa: dondurma sırasında takılan yayınları kaldığı yerden devam ettir.
  if (isActive && !account.isActive) {
    await resumeAfterActivation(accountId, account.needsReauth, "admin user-stores");
  }

  if (isActive && duration && duration !== "comp") {
    await recordPartnerCommission({
      account,
      plan: resolvedPlan,
      durationDays: Number(duration),
      paidAmountUsd,
    });
  }

  return NextResponse.json({ ok: true, isActive, plan: isActive ? resolvedPlan : undefined });
});

/** Partner komisyonu hatası aktivasyonu ASLA bozmaz — yalnız loglanır. */
async function recordPartnerCommission(args: {
  account: { id: string; userId: string; ebayUserId: string; user: { referredBy: { partnerDiscountPct: number } | null } };
  plan: PlanId;
  durationDays: number;
  paidAmountUsd: number | undefined;
}): Promise<void> {
  try {
    const discount = args.account.user.referredBy?.partnerDiscountPct ?? 0;
    const paymentUsd = args.paidAmountUsd ?? defaultPaymentUsd(args.plan, args.durationDays, discount);
    await recordStorePaymentCommission({
      customerId: args.account.userId,
      storeId: args.account.id,
      storeLabel: args.account.ebayUserId,
      plan: args.plan,
      paymentUsd,
    });
  } catch (err) {
    console.error("[admin user-stores] partner komisyonu yazılamadı", err instanceof Error ? err.message : "hata");
  }
}
