import { describe, test, expect } from "vitest";
import {
  buildSearchQuery,
  parseSearchItems,
  rankSearchCandidates,
  isPriceSane,
  decideSearchOutcome,
  canResearch,
  SEARCH_MAX_CHARS,
  SEARCH_MAX_TOKENS,
  RESEARCH_COOLDOWN_MS,
  REASON_NO_MATCH,
  REASON_SEARCH_FAILED,
  type SearchItem,
} from "@/lib/ebay/asin-search";
import { decideMatch } from "@/lib/ebay/asin-matcher";
import { planDiscovered } from "@/lib/ebay/listing-import";
import { cleanValue } from "@/lib/scanner/requests";
import type { ParsedEbayListing } from "@/lib/ebay/trading-parser";

const item = (over: Partial<SearchItem>): SearchItem => ({
  asin: "B08N5WRWNW",
  title: "",
  price: 25,
  currency: "USD",
  reviews: 100,
  position: 1,
  sponsored: false,
  ...over,
});

describe("buildSearchQuery", () => {
  test("pazarlama/eBay gürültüsünü ve emojileri atar, marka+model+isimleri korur", () => {
    const q = buildSearchQuery("🔥 NEW Sony WH-1000XM4 Wireless Headphones FREE SHIPPING Fast Ship!!! Brand New");
    expect(q).toBe("sony wh-1000xm4 wireless headphones");
  });

  test("adet kalıplarını (2 pack, lot of 3, 4 pcs) sorgudan çıkarır", () => {
    expect(buildSearchQuery("Silicone Phone Case 2 Pack Lot of 3 iPhone 13")).toBe("silicone phone case iphone 13");
  });

  test("tekrarlayan kelimeleri tekilleştirir", () => {
    expect(buildSearchQuery("Yoga Mat yoga mat Non Slip Mat")).toBe("yoga mat non slip");
  });

  test("en fazla 10 kelime ve 80 karakter (ScanRequest cleanValue sınırı)", () => {
    const long =
      "Portable Wireless Bluetooth Speaker Waterproof Outdoor Camping Hiking Cycling Travel Party Stereo Bass Subwoofer Loud Rechargeable Battery";
    const q = buildSearchQuery(long) as string;
    expect(q.split(" ").length).toBeLessThanOrEqual(SEARCH_MAX_TOKENS);
    expect(q.length).toBeLessThanOrEqual(SEARCH_MAX_CHARS);
  });

  test("uzun başlıkta sonda kalan model kodu kırpılmaz (öncelikli)", () => {
    const q = buildSearchQuery(
      "Portable Wireless Bluetooth Speaker Waterproof Outdoor Camping Hiking Cycling Travel Party Stereo Bass JBL-FLIP6X"
    ) as string;
    expect(q).toContain("jbl-flip6x");
    expect(q.split(" ").length).toBeLessThanOrEqual(SEARCH_MAX_TOKENS);
  });

  test("sonuç her zaman cleanValue(keyword) ile uyumlu (değişmeden geçer)", () => {
    const q = buildSearchQuery("Anker PowerCore 10000 Portable Charger Power Bank") as string;
    expect(cleanValue("keyword", q)).toBe(q);
  });

  test("çok kısa/genel başlık → null (aranmaz)", () => {
    expect(buildSearchQuery("NEW!!!")).toBeNull();
    expect(buildSearchQuery("Headphones")).toBeNull();
    expect(buildSearchQuery("")).toBeNull();
    expect(buildSearchQuery(null)).toBeNull();
  });

  test("ondalık sayıyı korur (3.5mm), sayı dışı noktaları atar", () => {
    expect(buildSearchQuery("3.5mm Aux Cable. Braided Nylon")).toBe("3.5mm aux cable braided nylon");
  });
});

describe("parseSearchItems", () => {
  test("eklenti sonuç biçimini ayrıştırır, geçersiz ASIN'leri atar", () => {
    const items = parseSearchItems({
      status: "done",
      items: [
        { asin: "b08n5wrwnw", title: "A", price: 19.99, currency: "usd", reviews: 12, position: 2, sponsored: false },
        { asin: "BAD", title: "kısa asin" },
        { asin: "B0ABCDEFGH", title: "B", price: -1, sponsored: true },
        null,
      ],
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ asin: "B08N5WRWNW", price: 19.99, currency: "USD", sponsored: false });
    expect(items[1]).toMatchObject({ asin: "B0ABCDEFGH", price: null, sponsored: true });
  });

  test("bozuk girdi → boş liste (fırlatmaz)", () => {
    expect(parseSearchItems(null)).toEqual([]);
    expect(parseSearchItems("x")).toEqual([]);
    expect(parseSearchItems({ items: "yok" })).toEqual([]);
  });
});

describe("isPriceSane", () => {
  test("makul oran geçer; ×5 üstü ve %15 altı geçmez", () => {
    expect(isPriceSane(30, "USD", 20, "USD")).toBe(true);
    expect(isPriceSane(10, "USD", 60, "USD")).toBe(false);
    expect(isPriceSane(800, "USD", 8, "USD")).toBe(false);
  });
  test("fiyat bilinmiyorsa ya da para birimi farklıysa karşılaştırmaz", () => {
    expect(isPriceSane(null, "USD", 8, "USD")).toBe(true);
    expect(isPriceSane(30, "USD", null, "USD")).toBe(true);
    expect(isPriceSane(30, "GBP", 600, "USD")).toBe(true);
  });
});

describe("rankSearchCandidates", () => {
  const listing = { title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", price: 250, currency: "USD" };

  test("en iyi adayı seçer", () => {
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0AAAAAAA1", title: "Generic Wireless Headphones Over Ear Bluetooth", position: 1 }),
      item({ asin: "B0AAAAAAA2", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones, Black", price: 228, position: 2 }),
    ]);
    expect(best?.asin).toBe("B0AAAAAAA2");
    expect(best!.score).toBeGreaterThanOrEqual(0.6);
  });

  test("sponsorlu sonuç atlanır (en iyi başlık olsa bile)", () => {
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0SPONSOR1", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", sponsored: true, price: 230 }),
    ]);
    expect(best).toBeNull();
  });

  test("sponsorlu atlanır, organik olan seçilir", () => {
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0SPONSOR1", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", sponsored: true, price: 230 }),
      item({ asin: "B0ORGANIC1", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones", price: 240, position: 5 }),
    ]);
    expect(best?.asin).toBe("B0ORGANIC1");
  });

  test("model kodu çelişkisi (XM3 vs XM4) reddedilir", () => {
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0MODELXM3", title: "Sony WH-1000XM3 Wireless Noise Cancelling Headphones Black", price: 240 }),
    ]);
    expect(best).toBeNull();
  });

  test("paket adedi çelişkisi (1'li vs 4'lü) reddedilir", () => {
    const l = { title: "Silicone Baking Mat Non Stick Reusable Kitchen 2 Pack", price: 20, currency: "USD" };
    const best = rankSearchCandidates(l, [
      item({ asin: "B0PACK4000", title: "Silicone Baking Mat Non Stick Reusable Kitchen 4 Pack", price: 18 }),
    ]);
    expect(best).toBeNull();
    const ok = rankSearchCandidates(l, [
      item({ asin: "B0PACK2000", title: "Silicone Baking Mat Non Stick Reusable Kitchen 2 Pack", price: 18 }),
    ]);
    expect(ok?.asin).toBe("B0PACK2000");
  });

  test("fiyat akıl kontrolü: Amazon fiyatı eBay'in ×5 üstü ya da %15 altı → reddedilir", () => {
    const tooHigh = rankSearchCandidates(listing, [
      item({ asin: "B0HIGHPRIC", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", price: 1500 }),
    ]);
    expect(tooHigh).toBeNull();
    const tooLow = rankSearchCandidates(listing, [
      item({ asin: "B0LOWPRICE", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", price: 12 }),
    ]);
    expect(tooLow).toBeNull();
  });

  test("eşik altı benzerlik → null", () => {
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0OTHERPRD", title: "Bluetooth Speaker Portable Waterproof Outdoor", price: 40 }),
    ]);
    expect(best).toBeNull();
  });

  test("tek ortak kelime (zayıf kanıt) kabul edilmez", () => {
    const l = { title: "Headphones", price: 30, currency: "USD" };
    expect(rankSearchCandidates(l, [item({ asin: "B0THINTTLE", title: "Headphones Wireless Bluetooth Over Ear Sport", price: 30 })])).toBeNull();
  });

  test("fiyatı bilinmeyen aday kabul edilir ama fiyatlı eşdeğerin altında puanlanır", () => {
    const t = "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black";
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0NOPRICE1", title: t, price: null, position: 1 }),
      item({ asin: "B0WITHPRCE", title: t, price: 240, position: 3 }),
    ]);
    expect(best?.asin).toBe("B0WITHPRCE");
  });

  test("eşit puanda organik sırası önde olan kazanır (deterministik)", () => {
    const t = "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black";
    const best = rankSearchCandidates(listing, [
      item({ asin: "B0POSITON3", title: t, price: 240, position: 3 }),
      item({ asin: "B0POSITON1", title: t, price: 240, position: 1 }),
    ]);
    expect(best?.asin).toBe("B0POSITON1");
  });

  test("aday yok → null", () => {
    expect(rankSearchCandidates(listing, [])).toBeNull();
  });
});

describe("decideSearchOutcome", () => {
  const listing = { title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", price: 250, currency: "USD" };
  const good = { items: [{ asin: "B0GOODMTCH", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", price: 240 }] };

  test("uygun aday → pending + detectedAsin (doğrulamaya devir)", () => {
    const o = decideSearchOutcome(listing, { status: "done", result: good });
    expect(o).toMatchObject({ matchStatus: "pending", detectedAsin: "B0GOODMTCH" });
    expect(o.matchConfidence).toBeGreaterThanOrEqual(0.6);
  });

  test("aday yok / sonuç boş → unmatched + 'eşleşen ürün bulunamadı'", () => {
    const o = decideSearchOutcome(listing, { status: "done", result: { status: "no_results", items: [] } });
    expect(o).toMatchObject({ matchStatus: "unmatched", detectedAsin: null, matchReason: REASON_NO_MATCH });
  });

  test("istek failed → unmatched + 'Arama yapılamadı'", () => {
    const o = decideSearchOutcome(listing, { status: "failed", result: null });
    expect(o).toMatchObject({ matchStatus: "unmatched", matchReason: REASON_SEARCH_FAILED });
  });
});

describe("canResearch (7 gün kuralı)", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  test("hiç aranmamış → evet", () => expect(canResearch(null, now)).toBe(true));
  test("6 gün önce arandı → hayır", () => expect(canResearch(new Date(now.getTime() - 6 * 86400_000), now)).toBe(false));
  test("tam 7 gün sonra → evet", () => expect(canResearch(new Date(now.getTime() - RESEARCH_COOLDOWN_MS), now)).toBe(true));
});

describe("decideMatch — aramadan gelen ASIN (detectedAsin)", () => {
  const input = { sku: "MY-SKU-1", ebayTitle: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", ebayPrice: 250 };
  const amazon = { asin: "B0GOODMTCH", title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones Black", price: 240 };

  test("SKU'da ASIN yok + aday yok → unmatched (eski davranış)", () => {
    expect(decideMatch(input, amazon).status).toBe("unmatched");
  });
  test("SKU'da ASIN yok + aramadan aday ASIN → aynı sıkı kapılarla confirmed", () => {
    const r = decideMatch({ ...input, detectedAsin: "B0GOODMTCH" }, amazon);
    expect(r).toMatchObject({ status: "confirmed", asin: "B0GOODMTCH" });
  });
  test("aramadan gelen aday model çelişkisinde yine review (otomatik takip YOK)", () => {
    const r = decideMatch({ ...input, detectedAsin: "B0GOODMTCH" }, { ...amazon, title: "Sony WH-1000XM3 Wireless Headphones Black" });
    expect(r.status).toBe("review");
  });
  test("SKU'daki ASIN aramadan gelene öncelikli", () => {
    const r = decideMatch({ ...input, sku: "B08N5WRWNW", detectedAsin: "B0GOODMTCH" }, amazon);
    expect(r.asin).toBe("B08N5WRWNW");
  });
});

describe("planDiscovered — keşifte ASIN'siz ilan → searching", () => {
  const listing = (over: Partial<ParsedEbayListing>): ParsedEbayListing => ({
    ebayItemId: "110012345678",
    ebaySku: null,
    title: "Anker PowerCore 10000 Portable Charger Power Bank",
    price: 29.99,
    currency: "USD",
    quantityAvailable: 3,
    imageUrl: null,
    site: "US",
    ...over,
  });

  test("SKU'da ASIN yok + başlık yeterli → searching + sorgu", () => {
    const p = planDiscovered(listing({ ebaySku: "CUSTOM-1" }));
    expect(p.matchStatus).toBe("searching");
    expect(p.searchQuery).toBe("anker powercore 10000 portable charger power bank");
    expect(p.detectedAsin).toBeNull();
  });
  test("SKU'da ASIN var → pending, arama yok", () => {
    const p = planDiscovered(listing({ ebaySku: "AZ-B08N5WRWNW-2" }));
    expect(p).toMatchObject({ matchStatus: "pending", detectedAsin: "B08N5WRWNW", searchQuery: null });
  });
  test("başlık aramaya yetmiyorsa unmatched kalır", () => {
    const p = planDiscovered(listing({ title: "NEW!!!", ebaySku: null }));
    expect(p.matchStatus).toBe("unmatched");
    expect(p.searchQuery).toBeNull();
  });
});
