import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn() }));

import { groupByTraffic } from "@/lib/listing-health/traffic-sync";
import { buildInventoryPut, parseWatchCount } from "@/lib/listing-health/title-revise";
import { buildMetricBars } from "@/lib/listing-health/dto";
import { buildFunnel } from "@/lib/listing-health/funnel";
import { startOfUtcDay } from "@/lib/listing-health/doctor-run";

describe("groupByTraffic", () => {
  it("raporda olmayan ilanları tek 'sıfır' grubunda toplar", () => {
    const rows = new Map([
      ["111111111111", { listingId: "111111111111", impressions: 40, views: 2, transactions: 0, ctrPct: 5 }],
    ]);
    const g = groupByTraffic(["111111111111", "222222222222", "333333333333"], rows);
    expect(g.size).toBe(2);
    const zero = [...g.values()].find((x) => x.data.impressions30d === 0)!;
    expect(zero.listingIds).toEqual(["222222222222", "333333333333"]);
    expect(zero.data.ctrPct).toBeNull();
  });
  it("aynı değerli ilanları birleştirir", () => {
    const mk = (id: string) => [id, { listingId: id, impressions: 10, views: 1, transactions: 0, ctrPct: 10 }] as const;
    const g = groupByTraffic(["100000000001", "100000000002"], new Map([mk("100000000001"), mk("100000000002")]));
    expect(g.size).toBe(1);
  });
});

describe("buildInventoryPut", () => {
  it("görselleri korur, salt-okunur alanları atar, özellikleri birleştirir", () => {
    const put = buildInventoryPut(
      {
        availability: { shipToLocationAvailability: { quantity: 2 } },
        condition: "NEW",
        product: { title: "Old", imageUrls: ["a.jpg"], aspects: { Brand: ["X"], Color: ["Red"] } },
        // @ts-expect-error salt-okunur alan
        sku: "EBAY-1",
      },
      { title: "New title", description: "<p>d</p>", aspects: { Color: ["Blue"] } }
    ) as { product: { title: string; imageUrls: string[]; aspects: Record<string, string[]> }; sku?: string };
    expect(put.sku).toBeUndefined();
    expect(put.product.title).toBe("New title");
    expect(put.product.imageUrls).toEqual(["a.jpg"]);
    expect(put.product.aspects).toEqual({ Brand: ["X"], Color: ["Blue"] });
    expect(put).toHaveProperty("availability");
    expect(put).toHaveProperty("condition", "NEW");
  });
});

describe("parseWatchCount", () => {
  it("WatchCount okur; alan yoksa (izleyen yok) 0; Item yoksa null", () => {
    expect(parseWatchCount("<GetItemResponse><Item><WatchCount>4</WatchCount></Item></GetItemResponse>")).toBe(4);
    expect(parseWatchCount("<GetItemResponse><Item><ItemID>1</ItemID></Item></GetItemResponse>")).toBe(0);
    expect(parseWatchCount("<GetItemResponse><Ack>Failure</Ack></GetItemResponse>")).toBeNull();
    expect(parseWatchCount("not xml <<")).toBeNull();
  });
});

describe("buildMetricBars", () => {
  it("renk durumlarını sınıra göre verir", () => {
    const bars = buildMetricBars({ defectRatePct: 0.5, casesRatePct: 0.25, lateShipmentRatePct: 9, trackingRatePct: 80 });
    const by = Object.fromEntries(bars.map((b) => [b.key, b.status]));
    expect(by.defect).toBe("good");
    expect(by.cases).toBe("warn"); // 0.25 >= 0.225
    expect(by.late).toBe("bad");
    expect(by.tracking).toBe("warn");
  });
  it("veri yoksa unknown", () => {
    expect(buildMetricBars(null).every((b) => b.status === "unknown")).toBe(true);
  });
});

describe("buildFunnel", () => {
  it("oranları hesaplar, sıfıra bölmeyi korur", () => {
    expect(buildFunnel({ impressions: 1000, views: 25, sales: 1 })).toMatchObject({ ctrPct: 2.5, conversionPct: 4 });
    expect(buildFunnel({ impressions: 0, views: 0, sales: 0 })).toMatchObject({ ctrPct: null, conversionPct: null });
  });
});

describe("startOfUtcDay", () => {
  it("UTC gün başlangıcı", () => {
    expect(startOfUtcDay(new Date("2026-12-12T23:59:00Z")).toISOString()).toBe("2026-12-12T00:00:00.000Z");
  });
});
