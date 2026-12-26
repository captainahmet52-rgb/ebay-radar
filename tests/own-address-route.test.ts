import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const update = vi.fn();
const ensureOwnLocation = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findFirst: (...a: unknown[]) => findFirst(...a), update: (...a: unknown[]) => update(...a) } } }));
vi.mock("@/lib/api-helpers", () => ({ requireAuth: (handler: (req: unknown, ctx: unknown) => unknown) => (req: unknown, ctx: unknown) => handler(req, ctx) }));
vi.mock("@/lib/ebay/policy-setup", () => ({ ensureOwnLocation: (...a: unknown[]) => ensureOwnLocation(...a) }));
import { PUT } from "@/app/api/ebay/accounts/[id]/own-address/route";
import { PATCH } from "@/app/api/ebay/accounts/[id]/ship-from/route";

const address = { addressLine1: "1 Main", city: "Austin", stateOrProvince: "TX", postalCode: "78701" };
const put = (body: unknown = address) => PUT(new Request("http://local", { method: "PUT", body: JSON.stringify(body) }) as never, { userId: "u1", params: Promise.resolve({ id: "a1" }) } as never);
const patch = (mode: string) => PATCH(new Request("http://local", { method: "PATCH", body: JSON.stringify({ mode }) }) as never, { userId: "u1", params: Promise.resolve({ id: "a1" }) } as never);

beforeEach(() => { findFirst.mockReset(); update.mockReset(); ensureOwnLocation.mockReset(); findFirst.mockResolvedValue({ id: "a1", marketplace: "EBAY_US", needsReauth: false, merchantLocationKeyOwn: "key" }); update.mockResolvedValue({ shipFromMode: "own", canListFromUs: true }); ensureOwnLocation.mockResolvedValue("key"); });

describe("own address routes", () => {
  it("başkasının mağazasına 404 döner", async () => { findFirst.mockResolvedValue(null); expect((await put()).status).toBe(404); expect(ensureOwnLocation).not.toHaveBeenCalled(); });
  it("yeniden yetkilendirme gerekiyorsa 409 döner", async () => { findFirst.mockResolvedValue({ id: "a1", marketplace: "EBAY_US", needsReauth: true }); expect((await put()).status).toBe(409); });
  it("geçersiz adreste eBay çağrılmaz", async () => { expect((await put({ city: "" })).status).toBe(400); expect(ensureOwnLocation).not.toHaveBeenCalled(); });
  it("önce konumu kurar, ardından tek güncelleme yapar", async () => { const res = await put(); expect(res.status).toBe(200); expect(ensureOwnLocation).toHaveBeenCalledTimes(1); expect(update).toHaveBeenCalledTimes(1); expect(ensureOwnLocation.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]); expect(update.mock.calls[0][0].data).toEqual({ ownAddress: { ...address, country: "US" }, merchantLocationKeyOwn: "key", shipFromMode: "own" }); });
  it("eBay hatasında 502 döner, DB'ye yazmaz ve hassas ayrıntı vermez", async () => { ensureOwnLocation.mockRejectedValue(new Error("raw secret address")); const res = await put(); expect(res.status).toBe(502); expect(update).not.toHaveBeenCalled(); expect(JSON.stringify(await res.json())).not.toContain("raw secret"); });
  it("anahtar yokken own PATCH 400 döner ve yazmaz", async () => { findFirst.mockResolvedValue({ id: "a1", marketplace: "EBAY_US", merchantLocationKeyOwn: null }); expect((await patch("own")).status).toBe(400); expect(update).not.toHaveBeenCalled(); });
  it("anahtar varken own PATCH 200 döner", async () => { expect((await patch("own")).status).toBe(200); expect(update).toHaveBeenCalledTimes(1); });
});
