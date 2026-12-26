import { describe, it, expect, vi, beforeEach } from "vitest";

const findUnique = vi.fn();
const ensureSellerSetup = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));
vi.mock("@/lib/ebay/policy-setup", () => ({ ensureSellerSetup: (...a: unknown[]) => ensureSellerSetup(...a) }));

import { getPolicyIds } from "@/lib/ebay/account";

const base = {
  marketplace: "EBAY_US",
  fulfillmentPolicyId: "F1",
  paymentPolicyId: "P1",
  returnPolicyId: "R1",
  merchantLocationKey: "LEAN-EBAY_US",
  merchantLocationKeyTr: "LEAN-TR",
  policiesCheckedAt: new Date(),
  shipFromMode: "auto",
  canListFromUs: null as boolean | null,
};

beforeEach(() => {
  findUnique.mockReset();
  ensureSellerSetup.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("getPolicyIds konum kararı", () => {
  it("auto + test yok → TR anahtarı; politikalar değişmez", async () => {
    findUnique.mockResolvedValue(base);
    const r = await getPolicyIds("a1");
    expect(r.shipFrom).toBe("TR");
    expect(r.offerLocationKey).toBe("LEAN-TR");
    expect(r).toMatchObject({ fulfillmentPolicyId: "F1", paymentPolicyId: "P1", returnPolicyId: "R1" });
    expect(ensureSellerSetup).not.toHaveBeenCalled();
  });
  it("auto + test geçti → ABD anahtarı", async () => {
    findUnique.mockResolvedValue({ ...base, canListFromUs: true });
    const r = await getPolicyIds("a1");
    expect(r.shipFrom).toBe("US");
    expect(r.offerLocationKey).toBe("LEAN-EBAY_US");
  });
  it("us modu test geçmese de ABD (uyarı arayüzde)", async () => {
    findUnique.mockResolvedValue({ ...base, shipFromMode: "us", canListFromUs: false });
    expect((await getPolicyIds("a1")).offerLocationKey).toBe("LEAN-EBAY_US");
  });
  it("own modu kendi adres anahtarını kullanır; anahtar yoksa hata verir ve TR'ye düşmez", async () => {
    findUnique.mockResolvedValue({ ...base, shipFromMode: "own", merchantLocationKeyOwn: "LEAN-OWN-abc123" });
    const r = await getPolicyIds("a1");
    expect(r.shipFrom).toBe("OWN");
    expect(r.offerLocationKey).toBe("LEAN-OWN-abc123");
    findUnique.mockResolvedValue({ ...base, shipFromMode: "own", merchantLocationKeyOwn: null });
    await expect(getPolicyIds("a1")).rejects.toThrow(/Kendi adresin eBay'e kaydedilemedi/);
  });
  it("TR gerekli ve anahtar yok → hemen kurar", async () => {
    findUnique.mockResolvedValue({ ...base, merchantLocationKeyTr: null });
    ensureSellerSetup.mockResolvedValue({
      fulfillmentPolicyId: "F1", paymentPolicyId: "P1", returnPolicyId: "R1",
      merchantLocationKey: "LEAN-EBAY_US", merchantLocationKeyTr: "LEAN-TR",
    });
    const r = await getPolicyIds("a1");
    expect(ensureSellerSetup).toHaveBeenCalledTimes(1);
    expect(r.offerLocationKey).toBe("LEAN-TR");
  });
  it("TR kurulamazsa Türkçe hata verir, ABD'ye SESSİZCE düşmez", async () => {
    findUnique.mockResolvedValue({ ...base, merchantLocationKeyTr: null });
    ensureSellerSetup.mockResolvedValue({
      fulfillmentPolicyId: "F1", paymentPolicyId: "P1", returnPolicyId: "R1",
      merchantLocationKey: "LEAN-EBAY_US", merchantLocationKeyTr: null,
    });
    await expect(getPolicyIds("a1")).rejects.toThrow(/Türkiye çıkış konumu/);
    ensureSellerSetup.mockRejectedValue(new Error("eBay 500"));
    await expect(getPolicyIds("a1")).rejects.toThrow(/Türkiye çıkış konumu/);
  });
  it("ABD çıkışında TR eksikse yayın bozulmaz (günlük bekleme içinde kurulum denenmez)", async () => {
    findUnique.mockResolvedValue({ ...base, canListFromUs: true, merchantLocationKeyTr: null, policiesCheckedAt: new Date() });
    const r = await getPolicyIds("a1");
    expect(r.offerLocationKey).toBe("LEAN-EBAY_US");
    expect(ensureSellerSetup).not.toHaveBeenCalled();
  });
  it("ABD çıkışında TR eksik + bekleme dolmuş → kurulum denenir, hata yayını bozmaz", async () => {
    findUnique.mockResolvedValue({ ...base, canListFromUs: true, merchantLocationKeyTr: null, policiesCheckedAt: new Date(Date.now() - 2 * 86400000) });
    ensureSellerSetup.mockRejectedValue(new Error("eBay 500"));
    const r = await getPolicyIds("a1");
    expect(ensureSellerSetup).toHaveBeenCalledTimes(1);
    expect(r.offerLocationKey).toBe("LEAN-EBAY_US");
  });
});
