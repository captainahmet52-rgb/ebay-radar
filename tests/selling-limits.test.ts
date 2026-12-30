import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ update: vi.fn(), updateMany: vi.fn(), fetchSellerUserInfo: vi.fn(), fetchSellingLimitsLeft: vi.fn(), fetchEbayUsername: vi.fn() }));
vi.mock("@/lib/ebay/identity", () => ({ fetchEbayUsername: m.fetchEbayUsername }));
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { update: m.update, updateMany: m.updateMany } } }));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn() }));
vi.mock("@/lib/ebay/trading", () => ({ fetchSellerUserInfo: m.fetchSellerUserInfo, fetchSellingLimitsLeft: m.fetchSellingLimitsLeft }));
vi.mock("@/lib/ebay/store-subscription", () => ({ fetchStoreTier: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/ebay/client", () => ({ EbayClient: class { get = async () => ({}); } }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: vi.fn() }));

import { parsePrivilege, refreshAccountLimits, wasNoticedToday } from "@/lib/ebay/selling-limits";
import { parseGetUserResponse } from "@/lib/ebay/trading-parser";

describe("parsePrivilege", () => {
  it("sellingLimit adet + tutar + para birimi", () => {
    expect(parsePrivilege({ sellingLimit: { amount: { value: "2500.0", currency: "USD" }, quantity: 50 } })).toEqual({
      qty: 50,
      amount: 2500,
      currency: "USD",
    });
  });

  it("limit yok / bozuk → null", () => {
    expect(parsePrivilege({})).toEqual({ qty: null, amount: null, currency: null });
    expect(parsePrivilege(null)).toEqual({ qty: null, amount: null, currency: null });
    expect(parsePrivilege({ sellingLimit: { quantity: "abc" } }).qty).toBeNull();
  });
});

describe("wasNoticedToday", () => {
  const now = new Date("2026-12-12T15:00:00Z");
  it("aynı UTC günü → true, dün / hiç → false", () => {
    expect(wasNoticedToday(new Date("2026-12-12T01:00:00Z"), now)).toBe(true);
    expect(wasNoticedToday(new Date("2026-12-11T23:59:00Z"), now)).toBe(false);
    expect(wasNoticedToday(null, now)).toBe(false);
  });
});

describe("parseGetUserResponse", () => {
  it("geri bildirim puanı + kayıt tarihi", () => {
    const xml = `<?xml version="1.0"?><GetUserResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Success</Ack>
      <User><FeedbackScore>42</FeedbackScore><RegistrationDate>2025-03-01T10:00:00.000Z</RegistrationDate><RegistrationAddress><Country>US</Country></RegistrationAddress></User></GetUserResponse>`;
    const r = parseGetUserResponse(xml);
    expect(r.ack).toBe("Success");
    expect(r.feedbackScore).toBe(42);
    expect(r.registrationCountry).toBe("US");
    expect(r.registrationDate?.toISOString()).toBe("2025-03-01T10:00:00.000Z");
  });

  it("alanlar yoksa null", () => {
    const r = parseGetUserResponse("<GetUserResponse><Ack>Failure</Ack></GetUserResponse>");
    expect(r).toEqual({ ack: "Failure", feedbackScore: null, registrationDate: null, registrationCountry: null });
  });
});

describe("refreshAccountLimits — ABD'de kayıtlı hesabı otomatik algılar", () => {
  const account = (marketplace: string) => ({
    id: "a1",
    marketplace,
    sellingLimitQty: null,
    sellingLimitAmount: null,
    sellingLimitCurrency: null,
    feedbackScore: null,
    ebayRegisteredAt: null,
  });
  const run = async (marketplace: string, country: string | null) => {
    m.fetchSellerUserInfo.mockResolvedValue({ ack: "Success", feedbackScore: 0, registrationDate: null, registrationCountry: country });
    await refreshAccountLimits(account(marketplace), { activeListings: 0, listedQty: 0, avgEbayPrice: null });
  };
  beforeEach(() => vi.clearAllMocks());

  it("US kayıt + US pazar → ABD konumu açılır, test sonucu (null olmayan) ezilmez", async () => {
    await run("EBAY_US", "US");
    expect(m.updateMany).toHaveBeenCalledTimes(1);
    expect(m.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: "a1", canListFromUs: null }, data: { canListFromUs: true } });
  });

  it("kalan limit okunursa 0 dahil yazılır, okunamazsa ikisi de null", async () => {
    m.fetchSellingLimitsLeft.mockResolvedValueOnce({ qty: 0, amount: 12.5 });
    await run("EBAY_US", null);
    expect(m.update.mock.calls[0][0].data).toMatchObject({ sellingLimitQtyLeft: 0, sellingLimitAmountLeft: 12.5 });
    m.fetchSellingLimitsLeft.mockRejectedValueOnce(new Error("500"));
    await run("EBAY_US", null);
    expect(m.update.mock.calls[1][0].data).toMatchObject({ sellingLimitQtyLeft: null, sellingLimitAmountLeft: null });
  });

  it("mağaza adı okunursa yazılır, okunamazsa eski ad korunur", async () => {
    m.fetchEbayUsername.mockResolvedValueOnce("brightness_home");
    await run("EBAY_US", null);
    expect(m.update.mock.calls[0][0].data.ebayUsername).toBe("brightness_home");
    m.fetchEbayUsername.mockRejectedValueOnce(new Error("500"));
    await run("EBAY_US", null);
    expect(m.update.mock.calls[1][0].data).not.toHaveProperty("ebayUsername");
  });

  it.each([["EBAY_US", "TR"], ["EBAY_US", null], ["EBAY_GB", "US"]])("%s + %s → dokunulmaz", async (mp, country) => {
    await run(mp, country);
    expect(m.updateMany).not.toHaveBeenCalled();
  });
});
