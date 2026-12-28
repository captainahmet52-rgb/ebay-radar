import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const auth = vi.fn();
const update = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => auth() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { update: (...a: unknown[]) => update(...a) } } }));
import { PATCH } from "@/app/api/auto-upload/settings/route";

const legacy = { autoUploadEnabled: true, uploadSchedule: "daily", uploadScheduleHour: 1, uploadDailyLimit: 10, uploadMinProfit: 0, uploadMinMarginPct: 0, uploadMinAmazonPrice: 0, uploadMaxAmazonPrice: 100, uploadPrimeOnly: false, uploadSoldWithinDays: null, uploadSourceMarket: "US", uploadEbaySite: "EBAY_US", uploadProfitMarginPct: 20, uploadQuantity: 1, uploadAutoPublish: false };
const call = (body: unknown) => PATCH(new Request("http://local", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never, { params: Promise.resolve({}) });
beforeEach(() => { auth.mockReset(); update.mockReset(); auth.mockResolvedValue({ user: { id: "u1" } }); update.mockResolvedValue({}); });

describe("PATCH /api/auto-upload/settings", () => {
  it("eski gövdeyi kabul eder ve yeni alan eklemez", async () => { expect((await call(legacy)).status).toBe(200); expect(update.mock.calls[0][0].data).not.toHaveProperty("uploadMarginTiers"); expect(update.mock.calls[0][0].data).not.toHaveProperty("uploadMinProfitAmount"); });
  it("ilan ayarları gönderilmezse data'ya eklenmez", async () => { expect((await call(legacy)).status).toBe(200); expect(update.mock.calls[0][0].data).not.toHaveProperty("ebayStripBrand"); expect(update.mock.calls[0][0].data).not.toHaveProperty("ebayPhotosInDescription"); });
  it("ilan ayarları gönderilince yazılır", async () => { expect((await call({ ...legacy, ebayStripBrand: true, ebayPhotosInDescription: false })).status).toBe(200); expect(update.mock.calls[0][0].data).toMatchObject({ ebayStripBrand: true, ebayPhotosInDescription: false }); });
  it("geçerli kademeyi yazar", async () => { const tiers = [{ upTo: 20, marginPct: 40 }, { upTo: null, marginPct: 20 }]; expect((await call({ ...legacy, uploadMarginTiers: tiers })).status).toBe(200); expect(update.mock.calls[0][0].data.uploadMarginTiers).toEqual(tiers); });
  it("null kademeyi Prisma.DbNull olarak yazar", async () => { expect((await call({ ...legacy, uploadMarginTiers: null })).status).toBe(200); expect(update.mock.calls[0][0].data.uploadMarginTiers).toBe(Prisma.DbNull); });
  it("geçersiz kademeyi reddeder", async () => { expect((await call({ ...legacy, uploadMarginTiers: [{ upTo: 0, marginPct: 20 }] })).status).toBe(400); expect(update).not.toHaveBeenCalled(); });
});
