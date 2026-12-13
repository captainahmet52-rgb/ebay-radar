import { describe, test, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  update: vi.fn(),
  ensureSellerSetup: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { ebayAccount: { findMany: mocks.findMany, update: mocks.update } },
}));
vi.mock("@/lib/ebay/policy-setup", () => ({ ensureSellerSetup: mocks.ensureSellerSetup }));

import { retryIncompleteSellerSetups, SETUP_RETRY_BATCH } from "@/lib/ebay/setup-retry";

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.update.mockResolvedValue({});
});

describe("retryIncompleteSellerSetups", () => {
  test("eksik her hesap için ensureSellerSetup çağırır ve düzelenleri sayar", async () => {
    mocks.findMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }]);
    mocks.ensureSellerSetup.mockResolvedValue({});

    const r = await retryIncompleteSellerSetups();

    expect(mocks.ensureSellerSetup.mock.calls.map((c) => c[0])).toEqual(["a1", "a2"]);
    expect(r).toEqual({ checked: 2, fixed: 2, failed: 0 });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  test("biri hata verse de diğerleri denenir; başarısızın policiesCheckedAt'ı güncellenir", async () => {
    mocks.findMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }, { id: "a3" }]);
    mocks.ensureSellerSetup
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("opt-in henüz işlenmedi"))
      .mockResolvedValueOnce({});

    const r = await retryIncompleteSellerSetups();

    expect(mocks.ensureSellerSetup).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ checked: 3, fixed: 2, failed: 1 });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const arg = mocks.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "a2" });
    expect(arg.data.policiesCheckedAt).toBeInstanceOf(Date);
  });

  test("hata mesajı 200 karaktere kesilerek loglanır", async () => {
    mocks.findMany.mockResolvedValue([{ id: "a1" }]);
    mocks.ensureSellerSetup.mockRejectedValue(new Error("x".repeat(500)));

    await retryIncompleteSellerSetups();

    const line = (console.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(line.startsWith("[setup-retry] a1 başarısız: ")).toBe(true);
    expect(line.length).toBe("[setup-retry] a1 başarısız: ".length + 200);
  });

  test("işaret güncellemesi de patlasa döngü sürer", async () => {
    mocks.findMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }]);
    mocks.ensureSellerSetup.mockRejectedValueOnce(new Error("hata")).mockResolvedValueOnce({});
    mocks.update.mockRejectedValue(new Error("db"));

    const r = await retryIncompleteSellerSetups();

    expect(r).toEqual({ checked: 2, fixed: 1, failed: 1 });
  });

  test("sorgu yalnız aktif hesapları ve boş alanlı olanları seçer, sınırlıdır", async () => {
    mocks.findMany.mockResolvedValue([]);

    const r = await retryIncompleteSellerSetups();

    expect(r).toEqual({ checked: 0, fixed: 0, failed: 0 });
    expect(mocks.ensureSellerSetup).not.toHaveBeenCalled();
    const q = mocks.findMany.mock.calls[0][0];
    expect(q.where.isActive).toBe(true);
    expect(q.where.OR).toEqual(
      expect.arrayContaining([
        { paymentPolicyId: null },
        { returnPolicyId: null },
        { fulfillmentPolicyId: null },
        { merchantLocationKey: null },
      ])
    );
    expect(q.select).toEqual({ id: true });
    expect(q.take).toBe(SETUP_RETRY_BATCH);
    expect(SETUP_RETRY_BATCH).toBe(25);
  });
});
