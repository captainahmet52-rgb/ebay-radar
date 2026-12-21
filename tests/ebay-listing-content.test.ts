import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { normalizeAmazonDetails, parseBrand, toHiResImage } from "@/lib/amazon-details";
import {
  MAX_ATTEMPTS,
  MEDIA_TIMEOUT_MS,
  buildImagePrompt,
  initialJobs,
  needsSubmit,
  readJobs,
  summarizeJobs,
  type ImageJob,
} from "@/lib/ebay/listing-media";
import {
  EBAY_TITLE_MAX,
  buildEbayCopyPrompt,
  finalizeAspects,
  languageFor,
  parseEbayCopy,
  type EbayCopyInput,
} from "@/lib/ebay/listing-copy";
import { BUILTIN_VERO_BRANDS, checkVeroRisk } from "@/lib/ebay/vero";
import { parseUploadPictureResponse, xmlEscape } from "@/lib/ebay/trading-parser";
import { HOLD_POLICY, missingAiKeys, planHold } from "@/lib/ebay/listing-content";
import type { CategoryAspect } from "@/lib/ebay/taxonomy";

function aspect(name: string, over: Partial<CategoryAspect["aspectConstraint"]> = {}, values: string[] = []): CategoryAspect {
  return {
    localizedAspectName: name,
    aspectConstraint: { aspectRequired: false, itemToAspectCardinality: "SINGLE", aspectMode: "FREE_TEXT", ...over },
    aspectValues: values.map((v) => ({ localizedValue: v })),
  };
}

describe("Amazon ayrıntıları", () => {
  it("marka metnini temizler", () => {
    expect(parseBrand("Visit the Anker Store")).toBe("Anker");
    expect(parseBrand("Brand: JISULIFE")).toBe("JISULIFE");
    expect(parseBrand("")).toBeNull();
  });

  it("küçük resmi büyük boyuta çevirir", () => {
    expect(toHiResImage("https://m.media-amazon.com/images/I/41abc._AC_US40_.jpg")).toBe(
      "https://m.media-amazon.com/images/I/41abc._AC_SL1500_.jpg"
    );
  });

  it("maddeleri, tabloyu ve görselleri normalize eder", () => {
    const d = normalizeAmazonDetails({
      brand: "Visit the JISULIFE Store",
      bullets: ["  Strong airflow  ", "x", "Strong airflow", "Long battery 4000mAh"],
      specs: [{ k: "Color", v: "Black" }, { k: "Customer Reviews", v: "4.5" }, { k: null, v: "y" }],
      detail_bullets: [{ k: "Item Weight ‏ : ‎", v: "‎ 8 ounces" }],
      landing_hires: "https://m.media-amazon.com/images/I/1._AC_SL1500_.jpg",
      thumbs: ["https://m.media-amazon.com/images/I/2._AC_US40_.jpg", "https://x/sprite.png"],
    });
    expect(d.brand).toBe("JISULIFE");
    expect(d.bullets).toEqual(["Strong airflow", "Long battery 4000mAh"]);
    expect(d.specs).toEqual({ Color: "Black", "Item Weight": "8 ounces" });
    expect(d.images).toEqual([
      "https://m.media-amazon.com/images/I/1._AC_SL1500_.jpg",
      "https://m.media-amazon.com/images/I/2._AC_SL1500_.jpg",
    ]);
  });
});

describe("SharkAPI görsel durumu", () => {
  const done = (kind: ImageJob["kind"], url: string): ImageJob => ({
    kind, jobId: "j", status: "done", imageUrl: url, attempts: 1, error: null,
  });

  it("3 görsel türü için prompt ürünü birebir korumayı şart koşar", () => {
    for (const kind of ["main", "lifestyle", "detail"] as const) {
      const p = buildImagePrompt(kind, "Amazon Basics Neck Fan");
      expect(p).toMatch(/IDENTICAL/);
      expect(p).not.toMatch(/amazon/i);
      expect(p.length).toBeLessThan(4000);
    }
    expect(buildImagePrompt("main", "Fan")).toMatch(/white background/i);
  });

  it("yeni işler gönderilmeli; hakkı biten gönderilmez", () => {
    const [j] = initialJobs();
    expect(needsSubmit(j)).toBe(true);
    expect(needsSubmit({ ...j, status: "failed", attempts: MAX_ATTEMPTS })).toBe(false);
    expect(needsSubmit({ ...j, status: "expired", attempts: 1 })).toBe(true);
  });

  it("hepsi bitince sırayla hazır", () => {
    const jobs = [done("detail", "c"), done("main", "a"), done("lifestyle", "b")];
    expect(summarizeJobs(readJobs(jobs), new Date(), new Date())).toEqual({ state: "ready", urls: ["a", "b", "c"] });
  });

  it("biri hâlâ üretiliyorsa bekler", () => {
    const jobs: ImageJob[] = [done("main", "a"), { ...done("lifestyle", ""), status: "processing", imageUrl: null }, done("detail", "c")];
    expect(summarizeJobs(jobs, new Date(), new Date()).state).toBe("pending");
  });

  it("2 saat dolunca biten görsellerle devam eder", () => {
    const started = new Date(Date.now() - MEDIA_TIMEOUT_MS - 1000);
    const jobs: ImageJob[] = [done("main", "a"), { ...done("lifestyle", ""), status: "queued", imageUrl: null }, done("detail", "c")];
    expect(summarizeJobs(jobs, started, new Date())).toEqual({ state: "ready", urls: ["a", "c"] });
  });

  it("hiç görsel yoksa failed", () => {
    const jobs = initialJobs().map((j) => ({ ...j, status: "failed" as const, attempts: MAX_ATTEMPTS, error: "refused" }));
    expect(summarizeJobs(jobs, new Date(), new Date())).toMatchObject({ state: "failed" });
  });

  it("bozuk JSON'dan güvenle okur", () => {
    expect(readJobs(null)).toHaveLength(3);
    expect(readJobs([{ kind: "x" }]).map((j) => j.kind)).toEqual(["main", "lifestyle", "detail"]);
  });
});

describe("eBay metni", () => {
  const aspects = [
    aspect("Brand", { aspectRequired: true }),
    aspect("Color", { aspectMode: "SELECTION_ONLY", itemToAspectCardinality: "MULTI" }, ["Black", "White"]),
    aspect("Type", { aspectRequired: true }),
    aspect("Power Source"),
  ];
  const input: EbayCopyInput = {
    amazonTitle: "JISULIFE Portable Neck Fan, Amazon Exclusive, 4000mAh",
    details: { brand: "JISULIFE", bullets: ["Quiet bladeless design keeps hair safe"], specs: { Color: "Black" }, images: [] },
    aspects,
    language: "en",
  };

  it("pazar dili: DE Almanca, diğerleri İngilizce", () => {
    expect(languageFor("EBAY_DE")).toBe("de");
    expect(languageFor("EBAY_AU")).toBe("en");
    expect(buildEbayCopyPrompt({ ...input, language: "de" })).toMatch(/German/);
  });

  it("aspect'leri kurallara göre süzer, zorunluları tamamlar", () => {
    const out = finalizeAspects({ color: ["black", "Purple"], Bogus: "x", "Power Source": ["USB", "Battery"] }, aspects, "JISULIFE");
    expect(out).toEqual({
      Color: ["Black"],
      "Power Source": ["USB"],
      Brand: ["JISULIFE"],
      Type: ["Does Not Apply"],
    });
  });

  it("NUMBER aspect değerlerini formata göre süzer", () => {
    const int32 = aspect("Durability Guarantee", { aspectDataType: "NUMBER", aspectFormat: "int32" });
    const number = aspect("Measurement", { aspectDataType: "NUMBER" });
    expect(finalizeAspects({ "Durability Guarantee": ["Permanent adhesive", "12", "1.5"], Measurement: "1.5" }, [int32, number], null)).toEqual({
      "Durability Guarantee": ["12"],
      Measurement: ["1.5"],
    });
  });

  it("model yanıtını ayrıştırır, Amazon adını siler, başlığı 80 karaktere çeker", () => {
    const longTitle = "JISULIFE Neck Fan Amazon " + "Portable Bladeless Rechargeable ".repeat(5);
    const text = JSON.stringify({
      title: longTitle,
      intro: "A hands-free bladeless neck fan that keeps you cool anywhere you go.",
      bullets: ["Bladeless — safe for long hair", "4000mAh battery for long days"],
      details: "",
      aspects: { Brand: "JISULIFE", Color: "Black" },
    });
    const copy = parseEbayCopy(`\`\`\`json\n${text}\n\`\`\``, input);
    expect(copy.title.length).toBeLessThanOrEqual(EBAY_TITLE_MAX);
    expect(copy.title).not.toMatch(/amazon/i);
    expect(copy.description).toContain("<li>Bladeless — safe for long hair</li>");
    expect(copy.aspects.Color).toEqual(["Black"]);
    expect(copy.aspects.Type).toEqual(["Does Not Apply"]);
  });

  it("riskli vaat → hata (yeniden üretilir)", () => {
    const text = JSON.stringify({
      title: "Neck Fan Portable Quiet",
      intro: "Arrives in 2 days with free shipping to your door anywhere.",
      bullets: ["Quiet motor design", "Long battery life"],
    });
    expect(() => parseEbayCopy(text, input)).toThrow(/Riskli/);
  });

  it("HTML kaçışlanır", () => {
    const text = JSON.stringify({
      title: "Neck Fan Portable Quiet Design",
      intro: "<script>alert(1)</script> keeps you cool on hot summer days.",
      bullets: ["Quiet motor design", "Long battery life"],
    });
    expect(parseEbayCopy(text, input).description).not.toContain("<script>");
  });

});

describe("VeRO kontrolü", () => {
  it("marka alanı birebir eşleşince engeller", () => {
    expect(checkVeroRisk({ brand: "Apple", title: "AirPods Pro" }, BUILTIN_VERO_BRANDS).blocked).toBe(true);
  });

  it("belirsiz marka adı başlıkta geçince engellemez", () => {
    expect(checkVeroRisk({ brand: "Bragg", title: "Apple Cider Vinegar 32oz" }, BUILTIN_VERO_BRANDS).blocked).toBe(false);
  });

  it("ayırt edici marka başlıkta geçince engeller", () => {
    expect(checkVeroRisk({ brand: null, title: "Kids Disney Princess Backpack" }, BUILTIN_VERO_BRANDS)).toMatchObject({
      blocked: true,
      matched: "Disney",
    });
  });

  it("taklit ifadesi engeller", () => {
    expect(checkVeroRisk({ brand: null, title: "Designer Inspired By Handbag" }, BUILTIN_VERO_BRANDS).blocked).toBe(true);
  });

  it("normal ürün geçer", () => {
    expect(checkVeroRisk({ brand: "JISULIFE", title: "Portable Neck Fan" }, BUILTIN_VERO_BRANDS).blocked).toBe(false);
  });
});

describe("EPS yükleme", () => {
  it("FullURL'i okur", () => {
    const xml = `<UploadSiteHostedPicturesResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Success</Ack>
      <SiteHostedPictureDetails><FullURL>https://i.ebayimg.com/00/s/abc/$_10.JPG</FullURL></SiteHostedPictureDetails>
      </UploadSiteHostedPicturesResponse>`;
    expect(parseUploadPictureResponse(xml)).toMatchObject({ ok: true, fullUrl: "https://i.ebayimg.com/00/s/abc/$_10.JPG" });
    expect(parseUploadPictureResponse("<UploadSiteHostedPicturesResponse><Ack>Failure</Ack></UploadSiteHostedPicturesResponse>").ok).toBe(false);
  });

  it("XML kaçışı", () => {
    expect(xmlEscape(`a&b<c>"'`)).toBe("a&amp;b&lt;c&gt;&quot;&apos;");
  });
});

describe("AI içerik yoksa ilan bekler (Amazon içeriğine düşülmez)", () => {
  it("eksik anahtarları sayar", () => {
    const keep = {
      a: process.env.ANTHROPIC_API_KEY,
      o: process.env.OMNIROUTE_BASE_URL,
      s: process.env.SHARKAPI_KEY,
    };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OMNIROUTE_BASE_URL;
    delete process.env.SHARKAPI_KEY;
    try {
      expect(missingAiKeys()).toEqual(["OMNIROUTE_BASE_URL veya ANTHROPIC_API_KEY", "SHARKAPI_KEY"]);
    } finally {
      if (keep.a !== undefined) process.env.ANTHROPIC_API_KEY = keep.a;
      if (keep.o !== undefined) process.env.OMNIROUTE_BASE_URL = keep.o;
      if (keep.s !== undefined) process.env.SHARKAPI_KEY = keep.s;
    }
  });

  it("ilk beklemede gecikme verir ve sayacı artırır", () => {
    expect(planHold("missing_keys", undefined)).toEqual({
      giveUp: false,
      delayMs: HOLD_POLICY.missing_keys.delayMs,
      holds: { missing_keys: 1 },
    });
  });

  it("türler ayrı sayılır", () => {
    const r = planHold("images_failed", { missing_keys: 40 });
    expect(r).toMatchObject({ giveUp: false, holds: { missing_keys: 40, images_failed: 1 } });
  });

  it("hak dolunca vazgeçer", () => {
    expect(planHold("images_failed", { images_failed: HOLD_POLICY.images_failed.max })).toEqual({ giveUp: true });
    expect(planHold("copy_failed", { copy_failed: HOLD_POLICY.copy_failed.max })).toEqual({ giveUp: true });
  });

  it("görsel yeniden üretimi para harcadığı için az tekrarlanır", () => {
    expect(HOLD_POLICY.images_failed.max).toBeLessThanOrEqual(2);
  });
});

describe("details_pending bekleme politikası", () => {
  it("5 dakikada bir, en fazla 40 kez", () => {
    expect(HOLD_POLICY.details_pending).toEqual({ delayMs: 5 * 60_000, max: 40 });
    expect(planHold("details_pending", { details_pending: 40 })).toEqual({ giveUp: true });
    expect(planHold("details_pending", undefined)).toMatchObject({ giveUp: false, holds: { details_pending: 1 } });
  });
});
