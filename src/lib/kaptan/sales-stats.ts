// Satış özeti — Kaptan "Bugün" sayfası ve Satış Havuzu üst kutuları.
// Gün/hafta Europe/Istanbul. Hedefler sabit (kolay değişsin diye sales-core'da).

import { prisma } from "@/lib/prisma";
import {
  DAILY_CALL_TARGET,
  POOL_NEW_DAYS,
  WEEK_SALES_TARGET,
  istanbulDayStart,
  istanbulWeekStart,
} from "@/lib/kaptan/sales-core";

export interface SalesSummary {
  todayCalls: number;
  dailyCallTarget: number;
  poolNew: number;
  myOpen: number;
  weekSales: number;
  weekSalesTarget: number;
  nextAppointmentAt: string | null;
}

export interface TodayTiles {
  calls: number;
  sales: number;
  appointments: number;
}

export async function getSalesSummary(userId: string, now: Date = new Date()): Promise<SalesSummary> {
  const dayStart = istanbulDayStart(now);
  const weekStart = istanbulWeekStart(now);
  const poolSince = new Date(now.getTime() - POOL_NEW_DAYS * 24 * 3600_000);

  const [todayCalls, poolNew, myOpen, weekSales, nextAppt] = await Promise.all([
    prisma.salesCallLog.count({ where: { userId, createdAt: { gte: dayStart } } }),
    prisma.salesLead.count({ where: { status: "pool", createdAt: { gte: poolSince } } }),
    prisma.salesLead.count({ where: { claimedById: userId, status: { in: ["claimed", "appointment"] } } }),
    prisma.salesCallLog.count({ where: { userId, outcome: "sold", createdAt: { gte: weekStart } } }),
    prisma.salesLead.findFirst({
      where: { claimedById: userId, status: "appointment", appointmentAt: { not: null } },
      orderBy: { appointmentAt: "asc" },
      select: { appointmentAt: true },
    }),
  ]);

  return {
    todayCalls,
    dailyCallTarget: DAILY_CALL_TARGET,
    poolNew,
    myOpen,
    weekSales,
    weekSalesTarget: WEEK_SALES_TARGET,
    nextAppointmentAt: nextAppt?.appointmentAt ? nextAppt.appointmentAt.toISOString() : null,
  };
}

/** Satış Havuzu sayfasındaki 3 kutu: bugünkü görüşme / satış / randevu (bu kullanıcı). */
export async function getTodayTiles(userId: string, now: Date = new Date()): Promise<TodayTiles> {
  const since = istanbulDayStart(now);
  const [calls, sales, appointments] = await Promise.all([
    prisma.salesCallLog.count({ where: { userId, createdAt: { gte: since } } }),
    prisma.salesCallLog.count({ where: { userId, outcome: "sold", createdAt: { gte: since } } }),
    prisma.salesCallLog.count({ where: { userId, outcome: "appointment", createdAt: { gte: since } } }),
  ]);
  return { calls, sales, appointments };
}
