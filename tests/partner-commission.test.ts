import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const d = {
    user: { findUnique: vi.fn(), update: vi.fn() },
    partnerCommission: { count: vi.fn(), create: vi.fn(), aggregate: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    partnerPayout: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn(), aggregate: vi.fn() },
    $transaction: vi.fn(),
  };
  d.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(d));
  return d;
});
const tg = vi.hoisted(() => ({ notifyUserTelegram: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/telegram", () => tg);
// access.ts next-auth içe aktarır; testte yalnız sabit gerekli.
vi.mock("@/lib/partner/access", () => ({ PARTNER_DEFAULT_RATE_PCT: 15 }));

import {
  computeCommissionUsd,
  decidePayout,
  defaultPaymentUsd,
  getPartnerBalance,
  PartnerError,
  recordStorePaymentCommission,
  requestPayout,
  voidCommission,
} from "@/lib/partner/commission";
import { checkPayoutRules } from "@/lib/partner/payout";
import { maskEmail } from "@/lib/partner/mask";
import { isNotifyEnabled } from "@/lib/partner/notify";
import { SettingsPatchSchema } from "@/lib/partner/settings";
import { customerStatus } from "@/lib/partner/customers";

const now = new Date("2026-12-13T12:00:00.000Z");
const DAY = 24 * 3600_000;
const input = { customerId: "c1", storeId: "s1", storeLabel: "mystore", plan: "starter", paymentUsd: 100 };

function referrer(over: Record<string, unknown> = {}) {
  return { id: "p1", email: "p@x.com", role: "user", isAffiliate: true, commissionRatePct: 20, partnerNotifyPrefs: null, ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.partnerCommission.count.mockResolvedValue(0);
  db.partnerCommission.create.mockResolvedValue({});
  tg.notifyUserTelegram.mockResolvedValue(true);
});

describe("computeCommissionUsd / defaultPaymentUsd", () => {
  it("kuruşa yuvarlar ve kayan nokta hatası yapmaz", () => {
    expect(computeCommissionUsd(100, 15)).toBe(15);
    expect(computeCommissionUsd(29.9, 15)).toBe(4.49); // 4.485 -> yukarı
    expect(computeCommissionUsd(59.9, 20)).toBe(11.98);
  });
  it("sıfır/negatif ödeme ve oran 0 verir", () => {
    expect(computeCommissionUsd(0, 15)).toBe(0);
    expect(computeCommissionUsd(-5, 15)).toBe(0);
    expect(computeCommissionUsd(100, 0)).toBe(0);
  });
  it("paket fiyatı × ay × (1-indirim)", () => {
    expect(defaultPaymentUsd("starter", 30, 0)).toBe(29.9);
    expect(defaultPaymentUsd("starter", 90, 0)).toBe(89.7);
    expect(defaultPaymentUsd("starter", 30, 10)).toBe(26.91);
    expect(defaultPaymentUsd("starter", 365, 0)).toBe(363.78);
  });
  it("bilinmeyen paket veya geçersiz gün 0", () => {
    expect(defaultPaymentUsd("yok", 30, 0)).toBe(0);
    expect(defaultPaymentUsd("starter", 0, 0)).toBe(0);
  });
});

describe("recordStorePaymentCommission", () => {
  it("ilk ödeme: kind=first, oran partnerden, Telegram gider", async () => {
    db.user.findUnique.mockResolvedValue({ referredBy: referrer() });
    const r = await recordStorePaymentCommission(input);
    expect(r).toMatchObject({ created: true, kind: "first", commissionUsd: 20 });
    expect(db.partnerCommission.create.mock.calls[0][0].data).toMatchObject({ partnerId: "p1", kind: "first", ratePct: 20, commissionUsd: 20, paymentUsd: 100 });
    const text = tg.notifyUserTelegram.mock.calls[0][1] as string;
    expect(text).toContain("$20.00");
    expect(text).toContain("mystore");
    expect(text).not.toContain("@");
  });
  it("önceki iptal edilmemiş komisyon varsa kind=renewal", async () => {
    db.user.findUnique.mockResolvedValue({ referredBy: referrer() });
    db.partnerCommission.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    const r = await recordStorePaymentCommission(input);
    expect(r.kind).toBe("renewal");
    expect(db.partnerCommission.count.mock.calls[1][0].where.status).toEqual({ not: "void" });
  });
  it("aynı mağazaya 5 dk içinde ikinci komisyon yazılmaz (çift tık)", async () => {
    db.user.findUnique.mockResolvedValue({ referredBy: referrer() });
    db.partnerCommission.count.mockResolvedValueOnce(1);
    const r = await recordStorePaymentCommission(input);
    expect(r).toMatchObject({ created: false, reason: "duplicate" });
    expect(db.partnerCommission.create).not.toHaveBeenCalled();
  });
  it("oran 0 ise varsayılan %15", async () => {
    db.user.findUnique.mockResolvedValue({ referredBy: referrer({ commissionRatePct: 0 }) });
    const r = await recordStorePaymentCommission(input);
    expect(r.commissionUsd).toBe(15);
  });
  it("admin e-postası affiliate olmasa da partner sayılır", async () => {
    process.env.ADMIN_EMAIL = "boss@x.com";
    db.user.findUnique.mockResolvedValue({ referredBy: referrer({ isAffiliate: false, email: "boss@x.com" }) });
    expect((await recordStorePaymentCommission(input)).created).toBe(true);
    delete process.env.ADMIN_EMAIL;
  });
  it("davet eden yoksa / affiliate değilse / ödeme 0 ise kayıt yok", async () => {
    db.user.findUnique.mockResolvedValueOnce({ referredBy: null });
    expect((await recordStorePaymentCommission(input)).reason).toBe("no_referrer");
    db.user.findUnique.mockResolvedValueOnce({ referredBy: referrer({ isAffiliate: false }) });
    expect((await recordStorePaymentCommission(input)).reason).toBe("not_partner");
    expect((await recordStorePaymentCommission({ ...input, paymentUsd: 0 })).reason).toBe("no_payment");
    expect(db.partnerCommission.create).not.toHaveBeenCalled();
  });
  it("bildirim tercihi kapalıysa Telegram gitmez; Telegram hatası fırlatmaz", async () => {
    db.user.findUnique.mockResolvedValue({ referredBy: referrer({ partnerNotifyPrefs: { commission: false } }) });
    await recordStorePaymentCommission(input);
    expect(tg.notifyUserTelegram).not.toHaveBeenCalled();

    db.user.findUnique.mockResolvedValue({ referredBy: referrer() });
    tg.notifyUserTelegram.mockRejectedValue(new Error("ağ"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordStorePaymentCommission(input)).resolves.toMatchObject({ created: true });
  });
});

describe("getPartnerBalance", () => {
  it("toplamları kuruşa yuvarlı döner", async () => {
    db.partnerCommission.aggregate
      .mockResolvedValueOnce({ _sum: { commissionUsd: "40.10" } }) // available
      .mockResolvedValueOnce({ _sum: { commissionUsd: 10 } }) // paid
      .mockResolvedValueOnce({ _sum: { commissionUsd: 5.5 } }) // this month
      .mockResolvedValueOnce({ _sum: { commissionUsd: 60.1 } }); // total
    db.partnerPayout.aggregate.mockResolvedValue({ _sum: { amountUsd: null } });
    const b = await getPartnerBalance("p1", now);
    expect(b).toEqual({ availableUsd: 40.1, paidTotalUsd: 10, earnedThisMonthUsd: 5.5, totalEarnedUsd: 60.1, pendingUsd: 0 });
    expect(db.partnerCommission.aggregate.mock.calls[0][0].where).toMatchObject({ status: "earned", payoutId: null });
  });
});

describe("checkPayoutRules", () => {
  const ok = { payoutInfo: "Ali TR12", availableUsd: 50, hasOpenRequest: false, lastRequestAt: null, now };
  it("tüm koşullar uygunsa hata yok (50 sınırı dahil)", () => {
    expect(checkPayoutRules(ok)).toBeNull();
  });
  it("ödeme bilgisi yoksa", () => {
    expect(checkPayoutRules({ ...ok, payoutInfo: "  " })).toMatch(/ödeme bilgilerini/);
    expect(checkPayoutRules({ ...ok, payoutInfo: null })).toMatch(/ödeme bilgilerini/);
  });
  it("50$ altı", () => {
    expect(checkPayoutRules({ ...ok, availableUsd: 49.99 })).toMatch(/en az \$50/);
  });
  it("açık talep varken", () => {
    expect(checkPayoutRules({ ...ok, hasOpenRequest: true })).toMatch(/bekleyen/);
  });
  it("14 gün dolmadan reddeder, dolunca izin verir", () => {
    expect(checkPayoutRules({ ...ok, lastRequestAt: new Date(now.getTime() - 13 * DAY) })).toMatch(/1 gün sonra/);
    expect(checkPayoutRules({ ...ok, lastRequestAt: new Date(now.getTime() - 14 * DAY) })).toBeNull();
  });
});

describe("requestPayout", () => {
  function setup(over: { info?: string | null; open?: unknown; last?: unknown; earned?: { id: string; commissionUsd: unknown }[] } = {}) {
    db.user.findUnique.mockResolvedValue({ partnerPayoutInfo: "info" in over ? over.info : "Ali TR12" });
    db.partnerPayout.findFirst.mockResolvedValueOnce(over.open ?? null).mockResolvedValueOnce(over.last ?? null);
    db.partnerCommission.findMany.mockResolvedValue(over.earned ?? [{ id: "k1", commissionUsd: 30 }, { id: "k2", commissionUsd: 25.5 }]);
    db.partnerPayout.create.mockResolvedValue({ id: "po1" });
    db.partnerCommission.updateMany.mockResolvedValue({ count: (over.earned ?? [1, 2]).length });
  }
  it("bakiyeyi talebe bağlar ve ödeme bilgisinin anlık kopyasını yazar", async () => {
    setup();
    const r = await requestPayout("p1", " acil ", now);
    expect(r).toEqual({ id: "po1", amountUsd: 55.5 });
    expect(db.partnerPayout.create.mock.calls[0][0].data).toMatchObject({ partnerId: "p1", amountUsd: 55.5, payoutInfo: "Ali TR12", note: "acil" });
    expect(db.partnerCommission.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: { in: ["k1", "k2"] } }, data: { payoutId: "po1" } });
  });
  it("kural ihlalinde PartnerError (400) fırlatır ve hiçbir şey yazmaz", async () => {
    setup({ earned: [{ id: "k1", commissionUsd: 10 }] });
    await expect(requestPayout("p1", undefined, now)).rejects.toBeInstanceOf(PartnerError);
    setup({ info: null });
    await expect(requestPayout("p1", undefined, now)).rejects.toMatchObject({ status: 400 });
    setup({ open: { id: "x" } });
    await expect(requestPayout("p1", undefined, now)).rejects.toThrow(/bekleyen/);
    setup({ last: { requestedAt: new Date(now.getTime() - 3 * DAY) } });
    await expect(requestPayout("p1", undefined, now)).rejects.toThrow(/2 haftada bir/);
    expect(db.partnerPayout.create).not.toHaveBeenCalled();
  });
  it("yarış: bağlanan satır sayısı tutmazsa 409", async () => {
    setup();
    db.partnerCommission.updateMany.mockResolvedValue({ count: 1 });
    await expect(requestPayout("p1", undefined, now)).rejects.toMatchObject({ status: 409 });
  });
});

describe("decidePayout", () => {
  beforeEach(() => {
    db.partnerPayout.findUnique.mockResolvedValue({ id: "po1", partnerId: "p1", amountUsd: 55.5, status: "requested" });
    db.user.findUnique.mockResolvedValue({ partnerNotifyPrefs: null });
  });
  it("paid: komisyonlar 'paid' olur, partner bilgilendirilir", async () => {
    await decidePayout("po1", "paid", undefined, now);
    expect(db.partnerPayout.update.mock.calls[0][0].data).toMatchObject({ status: "paid", decidedAt: now });
    expect(db.partnerCommission.updateMany.mock.calls[0][0]).toEqual({ where: { payoutId: "po1" }, data: { status: "paid" } });
    expect(tg.notifyUserTelegram.mock.calls[0][1]).toContain("$55.50");
  });
  it("rejected: komisyonlar serbest kalır (payoutId null), neden iletilir", async () => {
    await decidePayout("po1", "rejected", "IBAN hatalı", now);
    expect(db.partnerCommission.updateMany.mock.calls[0][0]).toEqual({ where: { payoutId: "po1" }, data: { payoutId: null } });
    expect(tg.notifyUserTelegram.mock.calls[0][1]).toContain("IBAN hatalı");
  });
  it("karara bağlanmış talep tekrar işlenmez; yoksa 404", async () => {
    db.partnerPayout.findUnique.mockResolvedValue({ id: "po1", partnerId: "p1", amountUsd: 1, status: "paid" });
    await expect(decidePayout("po1", "paid")).rejects.toMatchObject({ status: 409 });
    db.partnerPayout.findUnique.mockResolvedValue(null);
    await expect(decidePayout("nope", "paid")).rejects.toMatchObject({ status: 404 });
  });
  it("payout bildirimi kapalıysa Telegram gitmez", async () => {
    db.user.findUnique.mockResolvedValue({ partnerNotifyPrefs: { payout: false } });
    await decidePayout("po1", "paid", undefined, now);
    expect(tg.notifyUserTelegram).not.toHaveBeenCalled();
  });
});

describe("voidCommission", () => {
  it("yalnız earned ve talebe bağlı olmayanı iptal eder", async () => {
    db.partnerCommission.updateMany.mockResolvedValue({ count: 1 });
    await voidCommission("k1");
    expect(db.partnerCommission.updateMany.mock.calls[0][0].where).toEqual({ id: "k1", status: "earned", payoutId: null });
  });
  it("uygun satır yoksa 409", async () => {
    db.partnerCommission.updateMany.mockResolvedValue({ count: 0 });
    await expect(voidCommission("k1")).rejects.toMatchObject({ status: 409 });
  });
});

describe("yardımcılar", () => {
  it("maskEmail", () => {
    expect(maskEmail("ahmet@gmail.com")).toBe("ah***@gmail.com");
    expect(maskEmail("a@b.com")).toBe("a***@b.com");
    expect(maskEmail(null)).toBe("—");
    expect(maskEmail("bozuk")).toBe("***");
  });
  it("isNotifyEnabled: kayıt yoksa açık, yalnız false kapatır", () => {
    expect(isNotifyEnabled(null, "payout")).toBe(true);
    expect(isNotifyEnabled({ payout: false }, "payout")).toBe(false);
    expect(isNotifyEnabled({ payout: false }, "commission")).toBe(true);
  });
  it("customerStatus", () => {
    const future = new Date(now.getTime() + DAY);
    const past = new Date(now.getTime() - DAY);
    expect(customerStatus([{ paidUntil: future, trialEndsAt: null }], now)).toBe("Ödüyor");
    expect(customerStatus([{ paidUntil: past, trialEndsAt: future }], now)).toBe("Süresi doldu");
    expect(customerStatus([{ paidUntil: null, trialEndsAt: future }], now)).toBe("Denemede");
    expect(customerStatus([{ paidUntil: null, trialEndsAt: past }], now)).toBe("Henüz ödemedi");
    expect(customerStatus([], now)).toBe("Henüz ödemedi");
  });
});

describe("SettingsPatchSchema", () => {
  it("geçerli girişler", () => {
    expect(SettingsPatchSchema.safeParse({ discountPct: 5, payoutInfo: "Ali TR12", notes: "x", notifyPrefs: { commission: false } }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({}).success).toBe(true);
  });
  it("indirim yalnız 0/5/10", () => {
    for (const d of [3, 15, -5, "5"]) expect(SettingsPatchSchema.safeParse({ discountPct: d }).success).toBe(false);
  });
  it("uzunluk sınırları", () => {
    expect(SettingsPatchSchema.safeParse({ payoutInfo: "a".repeat(201) }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ payoutInfo: "a".repeat(200) }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({ notes: "a".repeat(20001) }).success).toBe(false);
  });
  it("bilinmeyen alan ve bildirim anahtarı reddedilir", () => {
    expect(SettingsPatchSchema.safeParse({ isAffiliate: true }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ notifyPrefs: { hack: true } }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ notifyPrefs: { coach: "evet" } }).success).toBe(false);
  });
});
