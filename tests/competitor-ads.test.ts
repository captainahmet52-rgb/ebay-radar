import { describe, it, expect } from "vitest";
import {
  buildKeyword,
  isTemplateText,
  mapApifyMetaAd,
  normalizeKeyword,
  parseAnalysis,
  rankAds,
  safeHttpsUrl,
  MAX_RANKED_ADS,
  type CompetitorAd,
} from "@/lib/competitor-ads/analyze";
import { buildUsAdLibraryUrl, classifyRunStatus } from "@/lib/competitor-ads/apify";

const NOW = new Date("2026-12-01T00:00:00Z");
const DAYS_AGO = (d: number) => Math.floor((NOW.getTime() - d * 86_400_000) / 1000);

function ad(id: string, daysRunning: number, variations = 1): CompetitorAd {
  return { id, pageName: null, bodyText: null, linkTitle: null, adLibraryUrl: null, startIso: null, daysRunning, variations };
}

describe("mapApifyMetaAd", () => {
  it("actor çıktısını eşler (gün sayısı, varyasyon, metin)", () => {
    const out = mapApifyMetaAd(
      {
        ad_archive_id: "123",
        page_name: "Cool Store",
        start_date: DAYS_AGO(30),
        collation_count: 4,
        ad_library_url: "https://www.facebook.com/ads/library/?id=123",
        snapshot: { body: { text: "Best organizer ever" }, title: "Shop now" },
      },
      NOW
    );
    expect(out).toMatchObject({
      id: "123",
      pageName: "Cool Store",
      bodyText: "Best organizer ever",
      linkTitle: "Shop now",
      daysRunning: 30,
      variations: 4,
    });
  });

  it("kimliksiz kayıt → null", () => {
    expect(mapApifyMetaAd({ page_name: "x" }, NOW)).toBeNull();
  });

  it("şablon metni ve kart yedeğini doğru işler", () => {
    const out = mapApifyMetaAd(
      { ad_archive_id: "9", snapshot: { body: { text: "{{product.brand}}" }, cards: [{ title: "Card title" }] } },
      NOW
    );
    expect(out?.bodyText).toBeNull();
    expect(out?.linkTitle).toBe("Card title");
    expect(out?.daysRunning).toBe(0);
    expect(out?.variations).toBe(1);
  });

  it("https olmayan bağlantıyı atar", () => {
    expect(mapApifyMetaAd({ ad_archive_id: "1", url: "javascript:alert(1)" }, NOW)?.adLibraryUrl).toBeNull();
  });
});

describe("safeHttpsUrl / isTemplateText", () => {
  it("yalnız https kabul eder", () => {
    expect(safeHttpsUrl("https://a.com/x")).toBe("https://a.com/x");
    expect(safeHttpsUrl("http://a.com")).toBeNull();
    expect(safeHttpsUrl("bozuk")).toBeNull();
    expect(safeHttpsUrl(null)).toBeNull();
  });

  it("şablon metni tanır", () => {
    expect(isTemplateText("{{product.name}} on sale")).toBe(true);
    expect(isTemplateText("Normal text")).toBe(false);
  });
});

describe("rankAds", () => {
  it("tekrarları atar, uzun yayın + çok varyasyon önce", () => {
    const ranked = rankAds([ad("a", 5), ad("b", 40), ad("c", 40, 3), ad("a", 5)]);
    expect(ranked.map((a) => a.id)).toEqual(["c", "b", "a"]);
  });

  it("en fazla MAX_RANKED_ADS döner", () => {
    const many = Array.from({ length: 50 }, (_, i) => ad(`id${i}`, i));
    expect(rankAds(many)).toHaveLength(MAX_RANKED_ADS);
  });
});

describe("buildKeyword / normalizeKeyword", () => {
  it("Radar terimini tercih eder", () => {
    expect(buildKeyword({ searchQuery: "  Posture  Corrector ", title: "x" })).toBe("posture corrector");
  });

  it("terim yoksa temiz başlığın ilk kelimeleri", () => {
    const k = buildKeyword({ searchQuery: null, title: "Portable Neck Fan Bladeless Rechargeable Mini" });
    expect(k.split(" ").length).toBeLessThanOrEqual(4);
    expect(k).toContain("neck fan");
  });

  it("uzunluğu sınırlar", () => {
    expect(normalizeKeyword("a".repeat(200)).length).toBeLessThanOrEqual(60);
  });
});

describe("parseAnalysis", () => {
  it("geçerli JSON'u kabul eder", () => {
    const a = parseAnalysis(
      'Sonuç: {"summary":"Rekabet orta.","hooks":["\\"Stop scrolling\\""],"angles":[],"offers":[],"recommendations":["Farklı açı dene"]}'
    );
    expect(a.recommendations).toHaveLength(1);
  });

  it("önerisiz çıktıyı reddeder", () => {
    expect(() => parseAnalysis('{"summary":"x","hooks":[],"angles":[],"offers":[],"recommendations":[]}')).toThrow();
  });
});

describe("apify yardımcıları", () => {
  it("Ad Library URL'i ABD + aktif + terim içerir", () => {
    const u = new URL(buildUsAdLibraryUrl("neck fan"));
    expect(u.searchParams.get("country")).toBe("US");
    expect(u.searchParams.get("active_status")).toBe("active");
    expect(u.searchParams.get("q")).toBe("neck fan");
  });

  it("run durumlarını sınıflar (kısmi sonuç da kullanılır)", () => {
    expect(classifyRunStatus("RUNNING", "d").kind).toBe("running");
    expect(classifyRunStatus("SUCCEEDED", "d")).toEqual({ kind: "finished", datasetId: "d" });
    expect(classifyRunStatus("TIMED-OUT", "d").kind).toBe("finished");
    expect(classifyRunStatus("FAILED", "d").kind).toBe("failed");
    expect(classifyRunStatus("SUCCEEDED", undefined).kind).toBe("failed");
  });
});
