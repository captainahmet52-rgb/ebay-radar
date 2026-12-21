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

/** Eski canlı politika hali: standart kargo servisi ve 3 gün hazırlık. */
const oldPolicy = (id: string) => ({
  ...buildFulfillmentPolicy(us, "ShippingMethodStandard"),
  name: POLICY_NAMES.fulfillment,
  fulfillmentPolicyId: id,
  handlingTime: { value: 3, unit: "DAY" },
});
const OLD_STANDARD = oldPolicy("f1");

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
    const d = decideFulfillmentPolicyUpdate(OLD_STANDARD, us, EXPRESS);
    expect(d.update).toBe(true);
    if (!d.update) return;
    expect(d.body.handlingTime).toEqual({ value: 2, unit: "DAY" });
    expect(d.body.shippingOptions[0].shippingServices[0].shippingServiceCode).toBe(EXPRESS);
    expect(decideFulfillmentPolicyUpdate(d.body, us, EXPRESS)).toEqual({ update: false });
  });

  it("alanlar eksikse güvenli taraf: güncelle", () => {
    expect(decideFulfillmentPolicyUpdate({}, us, EXPRESS).update).toBe(true);
  });
});

describe("syncReturnPolicy: iade + kargo politikaları", () => {
  it("yalnız ana kargo politikası güncellenir ve sürüm yazılır", async () => {
    ebayHas([OLD_STANDARD, { ...buildFulfillmentPolicy(us, EXPRESS), name: "Lean Automation - Shipping Fast", fulfillmentPolicyId: "f2" }]);
    expect(await syncReturnPolicy("a")).toBe("updated");
    expect(mocks.put.mock.calls.map((c) => c[0])).toEqual([
      "/sell/account/v1/fulfillment_policy/f1",
    ]);
    expect(mocks.put).toHaveBeenCalledTimes(1);
    expect(mocks.put.mock.calls[0][1]).toMatchObject({ name: POLICY_NAMES.fulfillment, globalShipping: false, handlingTime: { value: 2, unit: "DAY" } });
    expect(mocks.put.mock.calls[0][1].shippingOptions[0].shippingServices[0].shippingServiceCode).toBe(EXPRESS);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "a" }, data: { returnPolicyVersion: RETURN_POLICY_VERSION } });
  });

  it("bir kargo güncellemesi başarısızsa sürüm yazılmaz (ertesi gün yeniden denenir)", async () => {
    ebayHas([OLD_STANDARD]);
    mocks.put.mockRejectedValueOnce(new Error("eBay 500"));
    expect(await syncReturnPolicy("a")).toBe("failed");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("güncel politika yeniden yazılmaz", async () => {
    ebayHas([{ ...buildFulfillmentPolicy(us, EXPRESS), fulfillmentPolicyId: "f1" }]);
    expect(await syncReturnPolicy("a")).toBe("ok");
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("standart kargo politikası yoksa missing, sürüm yazılmaz", async () => {
    ebayHas([]);
    expect(await syncReturnPolicy("a")).toBe("missing");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
