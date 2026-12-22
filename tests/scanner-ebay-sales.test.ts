import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; kind: string; market: string; value: string; status: string; source: string; leasedBy: string | null; leasedUntil: Date | null; attempts: number; createdAt: Date };
let rows: Row[] = [];
const scanFindFirst = vi.fn();
const scanUpdate = vi.fn();

// where'in kullanılan alt kümesini değerlendiren küçük bellek-içi sahte (gerçek Postgres gibi her updateMany güncel durumu görür)
function matches(r: Row, w: Record<string, unknown>): boolean {
  return Object.entries(w).every(([k, v]) => {
    if (k === "OR") return (v as Record<string, unknown>[]).some((o) => matches(r, o));
    if (k === "id" && v && typeof v === "object" && "in" in v) return (v as { in: string[] }).in.includes(r.id);
    if (k === "leasedUntil" && v && typeof v === "object" && "lt" in v) return r.leasedUntil !== null && r.leasedUntil < (v as { lt: Date }).lt;
    if (k === "source" && v && typeof v === "object" && "not" in v) return r.source !== (v as { not: string }).not;
    if (k === "source" && v && typeof v === "object" && "notIn" in v) return !(v as { notIn: string[] }).notIn.includes(r.source);
    return (r as unknown as Record<string, unknown>)[k] === v;
  });
}

vi.mock("@/lib/prisma", () => ({
  prisma: {
    scanRequest: {
      findMany: async ({ where, take }: { where: Record<string, unknown>; take?: number }) => {
        await Promise.resolve();
        return rows.filter((r) => matches(r, where)).slice(0, take ?? 999).map((r) => ({ ...r }));
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const r of rows) {
          if (!matches(r, where)) continue;
          const { attempts, ...rest } = data as { attempts?: { increment: number } } & Record<string, unknown>;
          Object.assign(r, rest);
          if (attempts) r.attempts += attempts.increment;
          count++;
        }
        return { count };
      },
      findFirst: (...a: unknown[]) => scanFindFirst(...a),
      update: (...a: unknown[]) => scanUpdate(...a),
    },
    depotProduct: { updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/ops/notify", () => ({ notifyOperators: vi.fn(), notifyOwner: vi.fn() }));
vi.mock("@/lib/scanner/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/scanner/agents")>()), recordWork: vi.fn() }));

import { captchaNoticeTexts, ROLE_LABEL, SCANNER_ROLES } from "@/lib/scanner/agents";
import { sanitizeEbaySales } from "@/lib/scanner/ebay-sales";
import { cleanValue, kindFromParam, leaseRequests, ROLE_KIND, submitRequestResults } from "@/lib/scanner/requests";

const mkRow = (id: string, over: Partial<Row> = {}): Row => ({ id, kind: "ebay_sales", market: "US", value: "123456789012", status: "pending", source: "radar", leasedBy: null, leasedUntil: null, attempts: 0, createdAt: new Date(Number(id.replace(/\D/g, "")) || 1), ...over });
const agent = (id: string, role = "ebay_sales", market = "US") => ({ id, role, market }) as never;

describe("kind / rol eşlemesi", () => {
  it("ebay_sales rolü, kind'ı, etiketi ve results ?kind= değeri", () => {
    expect(ROLE_KIND.ebay_sales).toBe("ebay_sales");
    expect(ROLE_KIND.product).toBe("product");
    expect(ROLE_KIND.asin).toBe("keyword");
    expect(SCANNER_ROLES).toContain("ebay_sales");
    expect(ROLE_LABEL.ebay_sales).toBe("eBay satış okuyucu");
    expect(kindFromParam("ebay_sales")).toBe("ebay_sales");
    expect(kindFromParam("keyword")).toBe("keyword");
    expect(kindFromParam("product")).toBe("product");
    expect(kindFromParam(null)).toBe("product");
    expect(kindFromParam("saçma")).toBe("product");
  });
  it("ilan numarası 9-15 hane, diğeri geçersiz", () => {
    expect(cleanValue("ebay_sales", " 123456789012 ")).toBe("123456789012");
    expect(cleanValue("ebay_sales", "123456789")).toBe("123456789");
    for (const bad of ["12345678", "1234567890123456", "12345678a", "B0TEST0001", ""]) expect(cleanValue("ebay_sales", bad)).toBeNull();
  });
});

describe("sanitizeEbaySales", () => {
  const sale = { at: "2026-12-19T12:24:07.000Z", qty: 2, price: 8.99, variation: null };
  it("fazladan anahtarları (userId) atar", () => {
    const out = sanitizeEbaySales({ state: "ok", userId: "alici1", sales: [{ ...sale, userId: "alici1", buyer: "x" }] });
    expect(out).toEqual({ state: "ok", sales: [sale] });
    expect(JSON.stringify(out)).not.toContain("alici1");
  });
  it("none + boş satır geçerli", () => {
    expect(sanitizeEbaySales({ state: "none", sales: [] })).toEqual({ state: "none", sales: [] });
  });
  it("şemaya uymayanlar null", () => {
    for (const bad of [
      null, "x", {}, { state: "ok" },
      { state: "belki", sales: [] },
      { state: "none", sales: [sale] },
      { state: "ok", sales: [{ ...sale, qty: 0 }] },
      { state: "ok", sales: [{ ...sale, qty: 1.5 }] },
      { state: "ok", sales: [{ ...sale, at: "19 Dec 2026" }] },
      { state: "ok", sales: [{ ...sale, price: "8.99" }] },
      { state: "ok", sales: [{ at: sale.at, qty: 1 }] },
      { state: "ok", sales: Array.from({ length: 2001 }, () => sale) },
    ]) expect(sanitizeEbaySales(bad)).toBeNull();
  });
});

describe("submitRequestResults — ebay_sales", () => {
  beforeEach(() => {
    scanFindFirst.mockReset();
    scanUpdate.mockReset();
    scanFindFirst.mockResolvedValue({ attempts: 1, kind: "ebay_sales", market: "US", value: "123456789012" });
    scanUpdate.mockResolvedValue({});
  });
  it("geçerli sonuç yalnız sözleşme alanlarıyla saklanır", async () => {
    const sale = { at: "2026-12-19T12:24:07.000Z", qty: 1, price: null, variation: "Renk: Gümüş" };
    const out = await submitRequestResults(agent("a1"), [{ id: "r1", ok: true, result: { state: "ok", userId: "x", sales: [{ ...sale, userId: "x" }] } }]);
    expect(out.done).toBe(1);
    const data = scanUpdate.mock.calls[0][0].data;
    expect(data.status).toBe("done");
    expect(data.result).toEqual({ state: "ok", sales: [sale] });
  });
  it("şemaya uymayan sonuç başarısız sayılır (done'a girmez, sonuç saklanmaz)", async () => {
    const out = await submitRequestResults(agent("a1"), [{ id: "r1", ok: true, result: { state: "ok", sales: [{ at: "bozuk", qty: 1, price: null, variation: null }] } }]);
    expect(out.done).toBe(0);
    const data = scanUpdate.mock.calls[0][0].data;
    expect(data.status).toBe("pending");
    expect(data.error).toBe("sonuç şeması geçersiz");
    expect(data.result).toBeUndefined();
  });
  it("diğer kind'larda sonuç aynen saklanır (davranış değişmedi)", async () => {
    scanFindFirst.mockResolvedValue({ attempts: 1, kind: "keyword", market: "US", value: "kelime" });
    const result = { keyword: "x", fazla: { a: 1 } };
    await submitRequestResults(agent("a1", "asin"), [{ id: "r1", ok: true, result }]);
    expect(scanUpdate.mock.calls[0][0].data.result).toEqual(result);
  });
});

describe("leaseRequests — tek iş iki eklentiye gitmez", () => {
  beforeEach(() => {
    rows = [mkRow("r1"), mkRow("r2"), mkRow("r3")];
  });
  it("aynı anda iki eklenti kiralarken her iş yalnız birine verilir", async () => {
    const [a, b] = await Promise.all([leaseRequests(agent("A"), 1), leaseRequests(agent("B"), 1)]);
    const ids = [...a, ...b].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length); // çift yok
    // İkisi de aynı adayı (r1) görür; kaybeden boş döner — iş kaybolmaz, bir sonraki çağrıda r2 verilir
    expect(ids).toEqual(["r1"]);
    expect(rows.find((r) => r.id === "r1")?.leasedBy).toBe("A");
    const again = await leaseRequests(agent("B"), 1);
    expect(again.map((x) => x.id)).toEqual(["r2"]);
  });
  it("kirası süren iş alınmaz, süresi dolan iş başkasına geçer", async () => {
    await leaseRequests(agent("A"), 3);
    expect(await leaseRequests(agent("B"), 3)).toEqual([]);
    for (const r of rows) r.leasedUntil = new Date(Date.now() - 1000);
    expect((await leaseRequests(agent("B"), 3)).map((x) => x.id)).toEqual(["r1", "r2", "r3"]);
  });
  it("yalnız kendi rol/kind/site işini alır", async () => {
    rows = [mkRow("r1", { kind: "product" }), mkRow("r2", { market: "UK" }), mkRow("r3")];
    expect((await leaseRequests(agent("A"), 5)).map((x) => x.id)).toEqual(["r3"]);
  });
});

describe("CAPTCHA metni", () => {
  it("ebay_sales → eBay, diğer roller → Amazon", () => {
    for (const repeated of [false, true]) {
      const e = captchaNoticeTexts("VDS-1 · eBay satış okuyucu 1", "ebay_sales", repeated);
      expect(e.operators).toContain("eBay doğrulaması");
      expect(e.owner).toContain(repeated ? "eBay doğrulamasını" : "eBay doğrulaması");
      expect(e.operators + e.owner).not.toContain("Amazon");
      for (const role of ["stock", "product", "asin"]) {
        const t = captchaNoticeTexts("VDS-1 · x", role, repeated);
        expect(t.operators).toContain("Amazon doğrulaması");
        expect(t.operators + t.owner).not.toContain("eBay");
      }
    }
  });
});
