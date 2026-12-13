// Partner ayarları: müşteri indirimi, ödeme bilgisi, not defteri, bildirim tercihleri.
// Sözleşme (diğer sekmeler de kullanır): GET/PATCH /api/partner/settings.

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PartnerError } from "@/lib/partner/errors";

export const DISCOUNT_OPTIONS = [0, 5, 10] as const;
export const MAX_PAYOUT_INFO = 200;
export const MAX_NOTES = 20000;

export const NotifyPrefsSchema = z
  .object({
    newCustomer: z.boolean().optional(),
    commission: z.boolean().optional(),
    payout: z.boolean().optional(),
    reminder: z.boolean().optional(),
    coach: z.boolean().optional(),
  })
  .strict();

export const SettingsPatchSchema = z
  .object({
    discountPct: z.union([z.literal(0), z.literal(5), z.literal(10)], { errorMap: () => ({ message: "İndirim 0, 5 veya 10 olabilir" }) }).optional(),
    payoutInfo: z.string().trim().max(MAX_PAYOUT_INFO, `Ödeme bilgisi en fazla ${MAX_PAYOUT_INFO} karakter`).optional(),
    notes: z.string().max(MAX_NOTES, `Notlar en fazla ${MAX_NOTES} karakter`).optional(),
    notifyPrefs: NotifyPrefsSchema.optional(),
  })
  .strict();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export interface PartnerSettings {
  discountPct: number;
  payoutInfo: string;
  notes: string;
  notifyPrefs: Record<string, boolean>;
}

function toBoolRecord(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>;
}

export async function getPartnerSettings(userId: string): Promise<PartnerSettings> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { partnerDiscountPct: true, partnerPayoutInfo: true, partnerNotes: true, partnerNotifyPrefs: true },
  });
  return {
    discountPct: u?.partnerDiscountPct ?? 0,
    payoutInfo: u?.partnerPayoutInfo ?? "",
    notes: u?.partnerNotes ?? "",
    notifyPrefs: toBoolRecord(u?.partnerNotifyPrefs),
  };
}

export async function updatePartnerSettings(userId: string, patch: SettingsPatch): Promise<PartnerSettings> {
  const data: Prisma.UserUpdateInput = {};
  if (patch.discountPct !== undefined) data.partnerDiscountPct = patch.discountPct;
  if (patch.payoutInfo !== undefined) data.partnerPayoutInfo = patch.payoutInfo === "" ? null : patch.payoutInfo;
  if (patch.notes !== undefined) data.partnerNotes = patch.notes;
  if (patch.notifyPrefs !== undefined) {
    const current = await getPartnerSettings(userId);
    data.partnerNotifyPrefs = { ...current.notifyPrefs, ...patch.notifyPrefs };
  }
  if (Object.keys(data).length === 0) throw new PartnerError("Değiştirilecek bir şey yok");
  await prisma.user.update({ where: { id: userId }, data });
  return getPartnerSettings(userId);
}
