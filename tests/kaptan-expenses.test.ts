import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  kaptanExpense: { create: vi.fn(), updateMany: vi.fn() },
  kaptanServer: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
}));
const notify = vi.hoisted(() => ({ notifyOwner: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/ops/notify", () => notify);

import {
  createExpense,
  decideExpense,
  ExpenseInputSchema,
  istanbulDate,
  istanbulMonthRange,
  KaptanExpenseError,
  normalizeExpense,
  statusFor,
} from "@/lib/kaptan/expenses";

const now = new Date("2026-12-13T12:00:00.000Z");
const valid = { amountUsd: 12.5, description: "VDS ücreti", paidBy: "self" as const, kind: "vds" as const };

beforeEach(() => {
  vi.clearAllMocks();
  db.kaptanExpense.create.mockResolvedValue({ id: "e1" });
  db.user.findUnique.mockResolvedValue({ email: "kaptan@example.com" });
});

describe("ExpenseInputSchema", () => {
  it("geçerli girişi kabul eder", () => {
    expect(ExpenseInputSchema.safeParse(valid).success).toBe(true);
  });
  it("0, negatif ve 10000'den büyük tutarı reddeder; 10000 sınırdır", () => {
    for (const amountUsd of [0, -1, 10_000.01, 50_000]) {
      expect(ExpenseInputSchema.safeParse({ ...valid, amountUsd }).success).toBe(false);
    }
    expect(ExpenseInputSchema.safeParse({ ...valid, amountUsd: 10_000 }).success).toBe(true);
    expect(ExpenseInputSchema.safeParse({ ...valid, amountUsd: 0.01 }).success).toBe(true);
  });
  it("açıklama boş olamaz, tür ve ödeyen sınırlı", () => {
    expect(ExpenseInputSchema.safeParse({ ...valid, description: "   " }).success).toBe(false);
    expect(ExpenseInputSchema.safeParse({ ...valid, kind: "yemek" }).success).toBe(false);
    expect(ExpenseInputSchema.safeParse({ ...valid, paidBy: "baskasi" }).success).toBe(false);
  });
});

describe("normalizeExpense / statusFor", () => {
  it("kendi cebi iade bekler, şirket 'company' olur", () => {
    expect(statusFor("self")).toBe("pending_refund");
    expect(statusFor("company")).toBe("company");
  });
  it("tutar kuruşa yuvarlanır, tarih verilmezse İstanbul bugünü", () => {
    const n = normalizeExpense({ ...valid, amountUsd: 10.456 }, now);
    expect(n.amountUsd).toBe(10.46);
    expect(n.spentOn.toISOString()).toBe("2026-12-13T00:00:00.000Z");
  });
  it("UTC gece yarısından sonra İstanbul'da ertesi gündür", () => {
    expect(istanbulDate(new Date("2026-12-13T22:30:00.000Z"))).toBe("2026-12-14");
  });
  it("gelecek ve geçersiz tarihi reddeder", () => {
    expect(() => normalizeExpense({ ...valid, spentOn: "2026-12-20" }, now)).toThrow(KaptanExpenseError);
    expect(() => normalizeExpense({ ...valid, spentOn: "2026-02-31" }, now)).toThrow(KaptanExpenseError);
  });
  it("geçmiş tarihe izin verir", () => {
    expect(normalizeExpense({ ...valid, spentOn: "2026-12-01" }, now).spentOn.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("istanbulMonthRange", () => {
  it("ay sınırları İstanbul saatiyle (UTC-3 saat kayık)", () => {
    const { start, end } = istanbulMonthRange(now);
    expect(start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });
  it("ayın son gecesi UTC'de hâlâ eski ay ama İstanbul'da yeni ay", () => {
    const { start } = istanbulMonthRange(new Date("2026-12-31T22:00:00.000Z"));
    expect(start.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });
});

describe("createExpense", () => {
  it("kendi cebinden → pending_refund + sahibe anında bildirim", async () => {
    await createExpense("u1", valid, now);
    expect(db.kaptanExpense.create.mock.calls[0][0].data).toMatchObject({ userId: "u1", amountUsd: 12.5, status: "pending_refund", paidBy: "self" });
    expect(notify.notifyOwner).toHaveBeenCalledTimes(1);
    expect(notify.notifyOwner.mock.calls[0][0]).toBe("info");
    expect(notify.notifyOwner.mock.calls[0][1]).toContain("12.50");
  });
  it("şirket → company, bildirim yok", async () => {
    await createExpense("u1", { ...valid, paidBy: "company" }, now);
    expect(db.kaptanExpense.create.mock.calls[0][0].data.status).toBe("company");
    expect(notify.notifyOwner).not.toHaveBeenCalled();
  });
  it("kapalı sunucu seçilemez", async () => {
    db.kaptanServer.findUnique.mockResolvedValue({ id: "s1", name: "VDS-1", status: "closed" });
    await expect(createExpense("u1", { ...valid, serverId: "s1" }, now)).rejects.toThrow(/kapatılmış/);
    expect(db.kaptanExpense.create).not.toHaveBeenCalled();
  });
});

describe("decideExpense", () => {
  it("yalnız iade bekleyen harcama karara bağlanır", async () => {
    db.kaptanExpense.updateMany.mockResolvedValue({ count: 1 });
    await decideExpense("e1", "refunded", now);
    expect(db.kaptanExpense.updateMany).toHaveBeenCalledWith({ where: { id: "e1", status: "pending_refund" }, data: { status: "refunded", decidedAt: now } });
  });
  it("zaten karara bağlanmışsa 409 hatası", async () => {
    db.kaptanExpense.updateMany.mockResolvedValue({ count: 0 });
    await expect(decideExpense("e1", "rejected", now)).rejects.toMatchObject({ status: 409 });
  });
});
