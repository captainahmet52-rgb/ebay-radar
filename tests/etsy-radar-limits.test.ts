import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn(), groupBy: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyRadarListing: { findMany: m.findMany, groupBy: m.groupBy } } }));
vi.mock("@/lib/ebay/vero", async (original) => ({ ...(await original<typeof import("@/lib/ebay/vero")>()), loadVeroBrands: vi.fn().mockResolvedValue([]) }));

import { fetchRadarConcept } from "@/lib/etsy/radar-concept";
import { topSellerTitles } from "@/lib/etsy/radar-trends";

const copy = {
  title: "Sleepy Fox Crochet Keychain Cute Animal Bag Charm",
  description: "A cozy crocheted fox keychain with a rounded, sturdy shape. A sweet gift for animal lovers and collectors.",
  tags: Array.from({ length: 13 }, (_, i) => `fox gift ${i}`),
};

beforeEach(() => {
  vi.stubEnv("RADAR_API_URL", "https://radar.example/");
  vi.stubEnv("RADAR_APP_PASSWORD", "s3cret-pass");
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("fetchRadarConcept input limits", () => {
  it("keeps long product detail within the request limit", async () => {
    const productDetail = "D".repeat(800) + " RULES_END";
    const trend = "T".repeat(1200);
    const keywords = Array.from({ length: 25 }, (_, i) => `${String(i).padStart(2, "0")}${"K".repeat(78)}`);
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data: { subject: "Fox", details: "Round form", ...copy } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchRadarConcept({ category: "3D", product: "bookend", productDetail, avoid: [], trend, keywords });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.productDetail.length).toBeLessThanOrEqual(3000);
    expect(body.productDetail.startsWith(productDetail)).toBe(true);
    expect(body.productDetail).toContain(trend);
  });
});

describe("topSellerTitles input limits", () => {
  it("skips unusable and duplicate shop titles", async () => {
    m.findMany.mockResolvedValue([
      { title: "***", shopName: "A" },
      { title: "Black Cat Bookend", shopName: "A" },
      { title: "Custom Pet Portrait From Your Picture", shopName: "B" },
    ]);

    await expect(topSellerTitles("3D", "Bookend")).resolves.toEqual(["Black Cat Bookend"]);
  });
});
