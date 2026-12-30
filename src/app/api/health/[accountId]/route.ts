import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { buildMetricBars, SHIELD_EFFECT, type MetricsJson } from "@/lib/listing-health/dto";
import { LOW_IMPRESSIONS_30D } from "@/lib/listing-health/doctor";
import { loadRotationCapacity } from "@/lib/listing-health/rotation-run";
import {
  ROTATION_MIN_AGE_MAX,
  ROTATION_MIN_AGE_MIN,
  ROTATION_PER_DAY_CHOICES,
  rotationFloor,
} from "@/lib/listing-health/rotation";
import { OAUTH_SCOPE_VERSION } from "@/lib/ebay/oauth";

const DAY_MS = 24 * 3600 * 1000;
const DOCTOR_WINDOW_DAYS = 30;

async function ownedAccount(userId: string, accountId: string) {
  return prisma.ebayAccount.findFirst({
    where: { id: accountId, userId },
    select: {
      id: true, ebayUserId: true, ebayUsername: true, marketplace: true, isActive: true, oauthScopeVersion: true,
      sellerLevel: true, healthMetrics: true, healthCheckedAt: true, shieldMode: true, shieldReason: true,
      rotationPerDay: true, rotationMinAgeDays: true, rotationLastRunAt: true, rotationLastResult: true,
      sellingLimitQty: true, sellingLimitAmount: true,
    },
  });
}

export const GET = requireAuth(async (_req, { userId, params }) => {
  try {
    const { accountId } = await params;
    const acc = await ownedAccount(userId, accountId);
    if (!acc) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });

    const since = new Date(Date.now() - DOCTOR_WINDOW_DAYS * DAY_MS);
    const treatedWhere = { ebayAccountId: acc.id, doctorAt: { gte: since }, doctorAction: { in: ["seo_title", "price_nudge"] } };
    const [treated, recovered, rotated, capacity] = await Promise.all([
      prisma.listing.count({ where: treatedWhere }),
      // İyileşti: tedaviden sonra satış geldi ya da (başlık tedavisinde) gösterim eşiği aşıldı
      prisma.listing.count({
        where: {
          ...treatedWhere,
          OR: [
            { sales30d: { gt: 0 } },
            { doctorAction: "seo_title", impressions30d: { gte: LOW_IMPRESSIONS_30D } },
          ],
        },
      }),
      prisma.listingEvent.count({ where: { ebayAccountId: acc.id, type: "rotated", createdAt: { gte: since } } }),
      loadRotationCapacity(acc),
    ]);

    return NextResponse.json({
      data: {
        account: {
          id: acc.id,
          ebayUserId: acc.ebayUserId,
          ebayUsername: acc.ebayUsername,
          marketplace: acc.marketplace,
          isActive: acc.isActive,
        },
        needsReconnect: acc.oauthScopeVersion < OAUTH_SCOPE_VERSION,
        sellerLevel: acc.sellerLevel,
        healthCheckedAt: acc.healthCheckedAt,
        shield: {
          mode: acc.shieldMode,
          reason: acc.shieldReason,
          effect: SHIELD_EFFECT[acc.shieldMode] ?? SHIELD_EFFECT.normal,
        },
        metrics: buildMetricBars(acc.healthMetrics as MetricsJson),
        doctor: { windowDays: DOCTOR_WINDOW_DAYS, treated, recovered, rotated },
        rotation: {
          perDay: acc.rotationPerDay,
          minAgeDays: acc.rotationMinAgeDays,
          lastRunAt: acc.rotationLastRunAt,
          lastResult: acc.rotationLastResult,
          activeCount: capacity.activeCount,
          floor: rotationFloor(capacity.limitListings),
          limitKnown: capacity.limitListings !== null,
        },
      },
    });
  } catch (err) {
    console.error("[health GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});

const SettingsSchema = z
  .object({
    rotationPerDay: z
      .number()
      .int()
      .refine((n) => (ROTATION_PER_DAY_CHOICES as readonly number[]).includes(n), "Geçersiz günlük rotasyon sayısı")
      .optional(),
    rotationMinAgeDays: z.number().int().min(ROTATION_MIN_AGE_MIN).max(ROTATION_MIN_AGE_MAX).optional(),
  })
  .strict()
  .refine((v) => v.rotationPerDay !== undefined || v.rotationMinAgeDays !== undefined, "Değişiklik yok");

export const PATCH = requireAuth(async (req, { userId, params }) => {
  try {
    const { accountId } = await params;
    const acc = await prisma.ebayAccount.findFirst({ where: { id: accountId, userId }, select: { id: true } });
    if (!acc) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });

    const parsed = SettingsSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
    }
    const updated = await prisma.ebayAccount.update({
      where: { id: acc.id },
      data: parsed.data,
      select: { rotationPerDay: true, rotationMinAgeDays: true },
    });
    return NextResponse.json({ data: updated });
  } catch (err) {
    console.error("[health PATCH]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
