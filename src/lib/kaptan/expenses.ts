// Kaptan Paneli → Harcamalar. Kaptan'ın kendi cebinden yaptığı harcama (iade bekler) ya da
// şirket kartından yaptığı harcama. Operatör yalnız kendi harcamasını görür; admin hepsini görür ve karara bağlar.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { notifyOwner } from "@/lib/ops/notify";
import type { KaptanRole } from "@/lib/kaptan/access";
import { requireOpenServer } from "@/lib/kaptan/servers";

export class KaptanExpenseError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const EXPENSE_KINDS = ["vds", "chatgpt", "proxy", "other"] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];
export const EXPENSE_KIND_LABEL: Record<ExpenseKind, string> = {
  vds: "VDS / sunucu",
  chatgpt: "ChatGPT hesabı",
  proxy: "Proxy",
  other: "Diğer",
};
export type ExpenseStatus = "pending_refund" | "refunded" | "rejected" | "company";

export const MAX_EXPENSE_USD = 10_000;
const LIST_LIMIT = 200;
/** İstanbul UTC+3 (yaz saati yok). */
const ISTANBUL_OFFSET_MS = 3 * 3600_000;

/** İstanbul takvim günü "YYYY-MM-DD". */
export function istanbulDate(now: Date): string {
  return new Date(now.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
}

/** İstanbul ayının [başlangıç, bitiş) anları (UTC Date). */
export function istanbulMonthRange(now: Date): { start: Date; end: Date } {
  const shifted = new Date(now.getTime() + ISTANBUL_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  return { start: new Date(Date.UTC(y, m, 1) - ISTANBUL_OFFSET_MS), end: new Date(Date.UTC(y, m + 1, 1) - ISTANBUL_OFFSET_MS) };
}

/** Kim ödediyse duruma bakar: kendi cebi → iade bekler; şirket → şirket harcaması. */
export function statusFor(paidBy: "self" | "company"): ExpenseStatus {
  return paidBy === "self" ? "pending_refund" : "company";
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const ExpenseInputSchema = z.object({
  amountUsd: z
    .number({ invalid_type_error: "Tutarı rakamla yaz" })
    .gt(0, "Tutar 0'dan büyük olmalı")
    .max(MAX_EXPENSE_USD, `Tutar en fazla ${MAX_EXPENSE_USD.toLocaleString("en-US")} $ olabilir`),
  description: z.string().trim().min(1, "Ne için olduğunu yaz").max(200),
  paidBy: z.enum(["self", "company"]),
  kind: z.enum(EXPENSE_KINDS),
  spentOn: z.string().regex(DATE_ONLY, "Tarih geçersiz").optional(),
  serverId: z.string().trim().min(1).max(40).nullish(),
});
export type ExpenseInput = z.infer<typeof ExpenseInputSchema>;

/** Tutar kuruşa yuvarlanır; tarih verilmediyse bugün (İstanbul); gelecek tarih yazılamaz. */
export function normalizeExpense(input: ExpenseInput, now: Date): { amountUsd: number; spentOn: Date; status: ExpenseStatus } {
  const amountUsd = Math.round(input.amountUsd * 100) / 100;
  if (amountUsd <= 0) throw new KaptanExpenseError("Tutar 0'dan büyük olmalı");
  const today = istanbulDate(now);
  const day = input.spentOn ?? today;
  const spentOn = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(spentOn.getTime()) || spentOn.toISOString().slice(0, 10) !== day) throw new KaptanExpenseError("Tarih geçersiz");
  if (day > today) throw new KaptanExpenseError("Gelecek tarihli harcama yazılamaz");
  return { amountUsd, spentOn, status: statusFor(input.paidBy) };
}

export interface ExpenseView {
  id: string;
  amountUsd: number;
  description: string;
  paidBy: string;
  kind: string;
  spentOn: string;
  status: string;
  serverName: string | null;
  userEmail: string | null;
  decidedAt: string | null;
}

export interface ExpenseList {
  role: KaptanRole;
  pendingRefundUsd: number;
  monthTotalUsd: number;
  expenses: ExpenseView[];
}

const num = (v: { toString(): string } | null | undefined) => (v == null ? 0 : Number(v.toString()));

export async function listExpenses(userId: string, role: KaptanRole, now = new Date()): Promise<ExpenseList> {
  const scope = role === "admin" ? {} : { userId };
  const { start, end } = istanbulMonthRange(now);
  const [rows, pending, month] = await Promise.all([
    prisma.kaptanExpense.findMany({ where: scope, orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }], take: LIST_LIMIT }),
    prisma.kaptanExpense.aggregate({ where: { ...scope, paidBy: "self", status: "pending_refund" }, _sum: { amountUsd: true } }),
    prisma.kaptanExpense.aggregate({ where: { ...scope, status: { not: "rejected" }, spentOn: { gte: start, lt: end } }, _sum: { amountUsd: true } }),
  ]);
  const serverIds = [...new Set(rows.map((r) => r.serverId).filter((s): s is string => Boolean(s)))];
  const userIds = role === "admin" ? [...new Set(rows.map((r) => r.userId))] : [];
  const [servers, users] = await Promise.all([
    serverIds.length ? prisma.kaptanServer.findMany({ where: { id: { in: serverIds.slice(0, 200) } }, select: { id: true, name: true } }) : [],
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds.slice(0, 200) } }, select: { id: true, email: true } }) : [],
  ]);
  const serverName = new Map(servers.map((s) => [s.id, s.name]));
  const email = new Map(users.map((u) => [u.id, u.email]));
  return {
    role,
    pendingRefundUsd: num(pending._sum.amountUsd),
    monthTotalUsd: num(month._sum.amountUsd),
    expenses: rows.map((r) => ({
      id: r.id,
      amountUsd: num(r.amountUsd),
      description: r.description,
      paidBy: r.paidBy,
      kind: r.kind,
      spentOn: r.spentOn.toISOString().slice(0, 10),
      status: r.status,
      serverName: r.serverId ? serverName.get(r.serverId) ?? null : null,
      userEmail: role === "admin" ? email.get(r.userId) ?? null : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    })),
  };
}

export async function createExpense(userId: string, input: ExpenseInput, now = new Date()) {
  const norm = normalizeExpense(input, now);
  if (input.serverId) await requireOpenServer(input.serverId);
  const row = await prisma.kaptanExpense.create({
    data: {
      userId,
      amountUsd: norm.amountUsd,
      description: input.description,
      paidBy: input.paidBy,
      kind: input.kind,
      spentOn: norm.spentOn,
      serverId: input.serverId || null,
      status: norm.status,
    },
    select: { id: true },
  });
  if (input.paidBy === "self") {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    await notifyOwner(
      "info",
      `Kaptan harcama yazdı (iade bekliyor): ${norm.amountUsd.toFixed(2)} $ · ${EXPENSE_KIND_LABEL[input.kind]} — ${input.description}${u?.email ? ` (${u.email})` : ""}`
    );
  }
  return row;
}

/** Yalnız admin: iade bekleyen harcamayı "iade edildi" ya da "reddedildi" yapar. */
export async function decideExpense(id: string, decision: "refunded" | "rejected", now = new Date()) {
  const r = await prisma.kaptanExpense.updateMany({
    where: { id, status: "pending_refund" },
    data: { status: decision, decidedAt: now },
  });
  if (r.count === 0) throw new KaptanExpenseError("Bu harcama bulunamadı ya da zaten karara bağlanmış", 409);
}
