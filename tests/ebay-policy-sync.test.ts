import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { ebayAccount: { findUnique: mocks.findUnique, update: mocks.update } },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn().mockResolvedValue("t") }));
vi.mock("@/lib/ebay/trading", () => ({ fetchShippingServices: vi.fn(async () => []) }));
vi.mock("@/lib/ebay/client", () => ({
  EbayClient: class {
    get = mocks.get;
    post = mocks.post;
    put = mocks.put;
  },
}));

import {
  POLICY_NAMES,
  RETURN_POLICY_VERSION,
  buildFulfillmentPolicy,
  buildReturnPolicy,
  decideFulfillmentPolicyUpdate,
  policyProfileFor,
} from "@/lib/ebay/policy-defaults";
import { syncReturnPolicy } from "@/lib/ebay/policy-setup";

const us = policyProfileFor("EBAY_US");
const EXPRESS = "ShippingMethodExpress";
const RETURN = { ...buildReturnPolicy(us), returnPolicyId: "r1" };

/** 2026-12-21 öncesi canlıdaki hali: standart kargo servisi, 3 (normal) / 2 (hızlı) gün hazırlık. */
const oldPolicy = (name: string, id: string, days: number) => ({
  ...buildFulfillmentPolicy(us, "ShippingMethodStandard"),
  name,
  fulfillmentPolicyId: id,
  handlingTime: { value: days, unit: "DAY" },
});
const OLD_STANDARD = oldPolicy(POLICY_NAMES.fulfillment, "f1", 3);
const OLD_FAST = oldPolicy(POLICY_NAMES.fulfillmentFast, "f2", 2);

function ebayHas(fulfillmentPolicies: unknown[]) {
  mocks.get.mockImplementation(async (path: string) =>
    path.endsWith("/return_policy") ? { returnPolicies: [RETURN] } : { fulfillmentPolicies }
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.findUnique.mockResolvedValue({ marketplace: "EBAY_US" });
});

describe("decideFulfillmentPolicyUpdate", () => {
  it("eski 3 günlük politika güncellenir, ikinci kez gerekmez", () => {
    const d = decideFulfillmentPolicyUpdate(OLD_STANDARD, us, EXPRESS, "standard");
    expect(d.update).toBe(true);
    if (!d.update) return;
    expect(d.body.handlingTime).toEqual({ value: 2, unit: "DAY" });
    expect(d.body.shippingOptions[0].shippingServices[0].shippingServiceCode).toBe(EXPRESS);
    expect(decideFulfillmentPolicyUpdate(d.body, us, EXPRESS, "standard")).toEqual({ update: false });
  });

  it("alanlar eksikse güvenli taraf: güncelle", () => {
    expect(decideFulfillmentPolicyUpdate({}, us, EXPRESS).update).toBe(true);
  });
});

describe("syncReturnPolicy: iade + kargo politikaları", () => {
  it("eski kargo politikalarının ikisi de güncellenir ve sürüm yazılır", async () => {
    ebayHas([OLD_STANDARD, OLD_FAST]);
    expect(await syncReturnPolicy("a")).toBe("updated");
    expect(mocks.put.mock.calls.map((c) => c[0])).toEqual([
      "/sell/account/v1/fulfillment_policy/f1",
      "/sell/account/v1/fulfillment_policy/f2",
    ]);
    expect(mocks.put.mock.calls.map((c) => c[1].name)).toEqual([POLICY_NAMES.fulfillment, POLICY_NAMES.fulfillmentFast]);
    for (const [, body] of mocks.put.mock.calls) {
      expect(body.handlingTime).toEqual({ value: 2, unit: "DAY" });
      expect(body.shippingOptions[0].shippingServices[0].shippingServiceCode).toBe(EXPRESS);
    }
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "a" }, data: { returnPolicyVersion: RETURN_POLICY_VERSION } });
  });

  it("bir kargo güncellemesi başarısızsa sürüm yazılmaz (ertesi gün yeniden denenir)", async () => {
    ebayHas([OLD_STANDARD, OLD_FAST]);
    mocks.put.mockRejectedValueOnce(new Error("eBay 500"));
    expect(await syncReturnPolicy("a")).toBe("failed");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("hızlı politika yoksa atlanır; güncel olan yeniden yazılmaz", async () => {
    ebayHas([{ ...buildFulfillmentPolicy(us, EXPRESS), fulfillmentPolicyId: "f1" }]);
    expect(await syncReturnPolicy("a")).toBe("ok");
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("standart kargo politikası yoksa missing, sürüm yazılmaz", async () => {
    ebayHas([OLD_FAST]);
    expect(await syncReturnPolicy("a")).toBe("missing");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
