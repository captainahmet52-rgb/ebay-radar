import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sanitizeEbaySales } from "@/lib/scanner/ebay-sales";
import { sanitizeEbaySearch } from "@/lib/scanner/ebay-search";
import "../ebay-sales-extension/parser.js";

// Eklenti ayrıştırıcısı düz tarayıcı betiği: globalThis.LeanEbayParser'a yazar
type Table = { headers: string[]; rows: string[][]; noPurchases?: boolean };
type Parsed = { ok: true; result: { state: string; sales: { at: string; qty: number; price: number | null; variation: string | null }[] } } | { ok: false; error: string };
const P = (globalThis as unknown as {
  LeanEbayParser: {
    parseEbayDate(t: string): string | null;
    parsePrice(t: string): number | null;
    parseQty(t: string): number | null;
    parseHistory(t: Table, now?: number): Parsed;
    groupSoldCards(cards: { itemId: string; title: string; price: number | null }[]): { itemId: string; title: string; price: number | null; sold: number }[];
    parseSoldDate(text: string, nowMs: number): number | null;
    parseSoldSearch(input: { cards: { itemId: string; title: string; price: number | null; soldText?: string }[]; total: number | null; noResults: boolean }, sellerNowMs?: number): { ok: boolean; error?: string; result?: { state: string; total: number | null; items: { itemId: string; title: string; price: number | null; sold: number }[] } };
    classifyPage(s: Record<string, unknown>): string;
    nextGapMs(input: { doneSinceBreak: number; breakAt: number }, rnd?: () => number): { ms: number; isBreak: boolean; nextBreakAt: number };
  };
}).LeanEbayParser;

const NOW = Date.parse("2026-12-20T12:00:00Z");

describe("sold search parser", () => {
  it("filters invalid cards, groups duplicates and takes the first available price", () => {
    const cards = [
      { itemId: "123456789", title: "Vintage Blue Ceramic Mug", price: null },
      { itemId: "123456789", title: "Vintage Blue Ceramic Mug New Listing", price: 12.5 },
      { itemId: "987654321", title: "Vintage Blue Ceramic Mug", price: 10 },
      { itemId: "123456", title: "Fake product listing", price: 4 },
      { itemId: "222222222", title: "Shop on eBay", price: 1 },
    ];
    expect(P.groupSoldCards(cards)).toEqual([{ itemId: "123456789", title: "Vintage Blue Ceramic Mug", price: 12.5, sold: 3 }]);
  });
  it("parses no results and rejects empty unmarked pages", () => {
    expect(P.parseSoldSearch({ cards: [], total: 0, noResults: true })).toEqual({ ok: true, result: { state: "none", total: 0, items: [] } });
    expect(P.parseSoldSearch({ cards: [], total: null, noResults: false }).ok).toBe(false);
  });
});
describe("seller sold page (last 30 days)", () => {
  const card = (itemId: string, soldText: string) => ({ itemId, title: "Vintage Blue Ceramic Mug", price: 10, soldText });
  const parse = (...cards: ReturnType<typeof card>[]) => P.parseSoldSearch({ cards, total: 9, noResults: false }, NOW);

  it("reads US and UK dates, rejects invalid and future ones", () => {
    expect(P.parseSoldDate("Sold Dec 15, 2026", NOW)).toBe(Date.UTC(2026, 11, 15));
    expect(P.parseSoldDate("Sold 15 Dec 2026", NOW)).toBe(Date.UTC(2026, 11, 15));
    for (const bad of ["", "Sold", "Sold Foo 15, 2026", "Sold 31 Feb 2026", "Sold Dec 25, 2026"]) expect(P.parseSoldDate(bad, NOW)).toBeNull();
  });
  it("counts only readable cards from the last 30 days and never outputs soldText", () => {
    const r = parse(card("123456789", "Sold Dec 15, 2026"), card("123456789", "Sold 20 Nov 2026"), card("123456789", "Sold Nov 19, 2026"), card("123456789", ""));
    expect(r.result).toEqual({ state: "ok", total: 9, items: [{ itemId: "123456789", title: "Vintage Blue Ceramic Mug", price: 10, sold: 2 }] });
  });
  it("only old sales is a valid empty result; no readable date is a failure", () => {
    const old = parse(card("123456789", "Sold 1 Oct 2026"));
    expect(old.result).toEqual({ state: "none", total: 9, items: [] });
    expect(sanitizeEbaySearch(old.result)).toEqual(old.result);
    expect(parse(card("123456789", ""))).toEqual({ ok: false, error: "satış tarihi okunamadı" });
  });
  it("returns up to 240 items merged by itemId only; keyword search keeps title merge and 60", () => {
    const cards = Array.from({ length: 240 }, (_, i) => ({ itemId: String(100000000 + i), title: `Vintage Blue Ceramic Mug With Lid ${i}`, price: 10, soldText: "Sold Dec 15, 2026" }));
    const seller = P.parseSoldSearch({ cards, total: 240, noResults: false }, NOW).result;
    expect(seller?.items).toHaveLength(240);
    expect(sanitizeEbaySearch(seller)).toEqual(seller);
    expect(P.parseSoldSearch({ cards, total: 240, noResults: false }).result?.items).toMatchObject([{ sold: 240 }]);
    const distinct = cards.map((c, i) => ({ ...c, title: `Product number ${i} mug` }));
    expect(P.parseSoldSearch({ cards: distinct, total: 240, noResults: false }).result?.items).toHaveLength(60);
  });
  it("keyword search ignores dates", () => {
    expect(P.parseSoldSearch({ cards: [card("123456789", "")], total: 1, noResults: false }).result?.items[0].sold).toBe(1);
  });
});
const VAR_HEADERS = ["User ID", "Variation", "Buy it now price", "Quantity", "Date of purchase"];
const PLAIN_HEADERS = ["User ID", "Buy it now price", "Quantity", "Date of purchase"];

describe("nextGapMs", () => {
  const seq = (...v: number[]) => {
    let i = 0;
    return () => v[i++];
  };
  it("normal aralÄ±k sÄ±nÄ±rlarÄ±nÄ± kapsar ve breakAt deÄŸerini korur", () => {
    expect(P.nextGapMs({ doneSinceBreak: 0, breakAt: 12 }, seq(0.5, 0))).toEqual({ ms: 90_000, isBreak: false, nextBreakAt: 12 });
    expect(P.nextGapMs({ doneSinceBreak: 0, breakAt: 12 }, seq(0.5, 0.999999))).toEqual({ ms: 210_000, isBreak: false, nextBreakAt: 12 });
  });
  it("%12 dalgÄ±n bekleme aralÄ±ÄŸÄ±nÄ± kullanÄ±r", () => {
    expect(P.nextGapMs({ doneSinceBreak: 1, breakAt: 12 }, seq(0.1, 0)).ms).toBe(240_000);
    expect(P.nextGapMs({ doneSinceBreak: 1, breakAt: 12 }, seq(0.1, 0.999999)).ms).toBe(420_000);
  });
  it("mola tetikler, yeni eÅŸiÄŸi 12-20 seÃ§er", () => {
    expect(P.nextGapMs({ doneSinceBreak: 12, breakAt: 12 }, seq(0, 0))).toEqual({ ms: 480_000, isBreak: true, nextBreakAt: 12 });
    expect(P.nextGapMs({ doneSinceBreak: 12, breakAt: 12 }, seq(0.999999, 0.999999))).toEqual({ ms: 900_000, isBreak: true, nextBreakAt: 20 });
  });
});
describe("parseEbayDate", () => {
  it("PST −8, PDT −7 → UTC", () => {
    expect(P.parseEbayDate("19 Dec 2026 at 4:24:07am PST")).toBe("2026-12-19T12:24:07.000Z");
    expect(P.parseEbayDate("2 Oct 2026 at 8:21:53pm PDT")).toBe("2026-10-03T03:21:53.000Z");
    expect(P.parseEbayDate("17 Nov 2026 at 7:38:41am PST")).toBe("2026-11-17T15:38:41.000Z");
  });
  it("12am gece yarısı, 12pm öğle", () => {
    expect(P.parseEbayDate("5 Dec 2026 at 12:05:00am PST")).toBe("2026-12-05T08:05:00.000Z");
    expect(P.parseEbayDate("5 Dec 2026 at 12:05:00pm PST")).toBe("2026-12-05T20:05:00.000Z");
    expect(P.parseEbayDate("5 Dec 2026 at 12:00:00am GMT")).toBe("2026-12-05T00:00:00.000Z");
  });
  it("UK: GMT 0, BST +1", () => {
    expect(P.parseEbayDate("19 Dec 2026 at 4:24:07am GMT")).toBe("2026-12-19T04:24:07.000Z");
    expect(P.parseEbayDate("2 Jul 2026 at 1:30:00pm BST")).toBe("2026-07-02T12:30:00.000Z");
  });
  it("'Dec 19, 2026 at …' biçimi de kabul", () => {
    expect(P.parseEbayDate("Dec 19, 2026 at 4:24:07am PST")).toBe("2026-12-19T12:24:07.000Z");
  });
  it("bilinmeyen saat dilimi / bozuk metin / olmayan gün → null", () => {
    for (const bad of ["19 Dec 2026 at 4:24:07am EST", "19 Dec 2026 at 4:24:07am", "yarın", "", "31 Feb 2026 at 1:00:00am PST", "19 Foo 2026 at 4:24:07am PST", "19 Dec 2026 at 13:00:00pm PST", "19 Dec 2026 at 4:75:07am PST"]) {
      expect(P.parseEbayDate(bad)).toBeNull();
    }
  });
});

describe("parsePrice / parseQty", () => {
  it("fiyat", () => {
    expect(P.parsePrice("US $8.99")).toBe(8.99);
    expect(P.parsePrice("£8.99")).toBe(8.99);
    expect(P.parsePrice("US $1,234.50")).toBe(1234.5);
    expect(P.parsePrice("Sold as a special offer")).toBeNull();
    expect(P.parsePrice("")).toBeNull();
  });
  it("adet", () => {
    expect(P.parseQty("1")).toBe(1);
    expect(P.parseQty("1,234")).toBe(1234);
    for (const bad of ["0", "", "abc", "1.5", "-2", "1,23"]) expect(P.parseQty(bad)).toBeNull();
  });
});

describe("parseHistory", () => {
  it("varyasyonlu ilan (gerçek örnek satırlar)", () => {
    const r = P.parseHistory(
      {
        headers: VAR_HEADERS,
        rows: [
          ["", 'Color: Silver Size: 3" x 5" QTY: 100PCS', "US $8.99", "1", "19 Dec 2026 at 4:24:07am PST"],
          ["", "Qty: 5000 Labels(2 Stack)", "Sold as a special offer", "2", "17 Nov 2026 at 7:38:41am PST"],
          ["", "", "US $17.70", "1", "2 Oct 2026 at 8:21:53pm PDT"],
        ],
      },
      NOW
    );
    expect(r).toEqual({
      ok: true,
      result: {
        state: "ok",
        sales: [
          { at: "2026-12-19T12:24:07.000Z", qty: 1, price: 8.99, variation: 'Color: Silver Size: 3" x 5" QTY: 100PCS' },
          { at: "2026-11-17T15:38:41.000Z", qty: 2, price: null, variation: "Qty: 5000 Labels(2 Stack)" },
          { at: "2026-10-03T03:21:53.000Z", qty: 1, price: 17.7, variation: null },
        ],
      },
    });
  });
  it("varyasyonsuz ilan (Variation sütunu yok): sütunlar başlığa göre bulunur", () => {
    const r = P.parseHistory({ headers: PLAIN_HEADERS, rows: [["", "£8.99", "1,234", "19 Dec 2026 at 4:24:07am GMT"]] }, NOW);
    expect(r).toEqual({ ok: true, result: { state: "ok", sales: [{ at: "2026-12-19T04:24:07.000Z", qty: 1234, price: 8.99, variation: null }] } });
  });
  it("sütun sırası değişse de başlığa göre okur; User ID değeri asla çıktıya girmez", () => {
    const r = P.parseHistory({ headers: ["Date of purchase", "Quantity", "User ID", "Buy it now price"], rows: [["19 Dec 2026 at 4:24:07am PST", "3", "gizli_alici", "US $5.00"]] }, NOW);
    expect(r.ok && r.result.sales[0]).toEqual({ at: "2026-12-19T12:24:07.000Z", qty: 3, price: 5, variation: null });
    expect(JSON.stringify(r)).not.toContain("gizli_alici");
  });
  it("sonuç sunucu şemasından geçer", () => {
    const r = P.parseHistory({ headers: VAR_HEADERS, rows: [["", "", "US $17.70", "1", "2 Oct 2026 at 8:21:53pm PDT"]] }, NOW);
    expect(r.ok && sanitizeEbaySales(r.result)).toEqual(r.ok && r.result);
  });
  it("satışsız ilan (gerçek sayfa: boş tablo + \"No purchases have been made.\") → none", () => {
    const none = { ok: true, result: { state: "none", sales: [] } };
    expect(P.parseHistory({ headers: [], rows: [], noPurchases: true }, NOW)).toEqual(none);
    expect(P.parseHistory({ headers: VAR_HEADERS, rows: [], noPurchases: true }, NOW)).toEqual(none);
    expect(P.parseHistory({ headers: VAR_HEADERS, rows: [["", "", "", "", ""]], noPurchases: true }, NOW)).toEqual(none);
  });
  it("boş tablo + metin YOK (yarım yüklenmiş sayfa) → okunamadı, none değil", () => {
    for (const t of [{ headers: [], rows: [] }, { headers: [], rows: [], noPurchases: false }, { headers: VAR_HEADERS, rows: [] }]) {
      expect(P.parseHistory(t, NOW).ok).toBe(false);
    }
  });
  it("satır varsa noPurchases metni sonucu değiştirmez", () => {
    const r = P.parseHistory({ headers: PLAIN_HEADERS, rows: [["", "US $1.00", "1", "19 Dec 2026 at 4:24:07am PST"]], noPurchases: true }, NOW);
    expect(r.ok && r.result.state).toBe("ok");
  });
  it("90 günden eski satırlar atılır", () => {
    const r = P.parseHistory({ headers: PLAIN_HEADERS, rows: [["", "US $1.00", "1", "1 Jan 2026 at 1:00:00am PST"], ["", "US $2.00", "2", "10 Dec 2026 at 1:00:00am PST"]] }, NOW);
    expect(r.ok && r.result.sales.map((s) => s.qty)).toEqual([2]);
  });
  it("bozuk satır → tüm sayfa okunamadı (uydurma yok)", () => {
    const good = ["", "US $1.00", "1", "19 Dec 2026 at 4:24:07am PST"];
    for (const bad of [
      ["", "US $1.00", "x", "19 Dec 2026 at 4:24:07am PST"], // adet
      ["", "US $1.00", "0", "19 Dec 2026 at 4:24:07am PST"],
      ["", "US $1.00", "1", "dün"], // tarih
      ["", "US $1.00", "1", "19 Dec 2026 at 4:24:07am EST"], // saat dilimi
      ["", "US $1.00"], // eksik hücre
    ]) {
      const r = P.parseHistory({ headers: PLAIN_HEADERS, rows: [good, bad] }, NOW);
      expect(r.ok).toBe(false);
    }
  });
  it("tanınmayan başlık → okunamadı; hata metni sayfa içeriği taşımaz", () => {
    const r = P.parseHistory({ headers: ["Foo", "Bar"], rows: [["a", "b"]] }, NOW);
    expect(r).toEqual({ ok: false, error: "tablo başlıkları tanınmadı" });
  });
  it("en fazla 2000 satır, en yeniler", () => {
    const rows = Array.from({ length: 2100 }, (_, i) => ["", "US $1.00", "1", `${1 + (i % 28)} Dec 2026 at ${1 + (i % 11)}:00:00am PST`]);
    const r = P.parseHistory({ headers: PLAIN_HEADERS, rows }, NOW);
    expect(r.ok && r.result.sales.length).toBe(2000);
  });
});

describe("classifyPage", () => {
  const base = { url: "https://www.ebay.com/bin/purchaseHistory?item=123456789012", title: "Item Purchase History", heading: "Item Purchase History", hasTable: true, bodyHead: "" };
  it("geçmiş sayfası", () => {
    expect(P.classifyPage(base)).toBe("history");
    expect(P.classifyPage({ ...base, hasTable: false })).toBe("history");
  });
  it("bot kontrolü", () => {
    expect(P.classifyPage({ url: "https://www.ebay.com/splashui/challenge?x=1", title: "", heading: "", hasTable: false, bodyHead: "" })).toBe("captcha");
    expect(P.classifyPage({ ...base, url: "https://www.ebay.com/x", title: "Pardon Our Interruption", heading: "", hasTable: false })).toBe("captcha");
    expect(P.classifyPage({ ...base, title: "eBay", heading: "", hasTable: false, bodyHead: "please verify yourself to continue" })).toBe("captcha");
  });
  it("giriş isteği", () => {
    expect(P.classifyPage({ url: "https://signin.ebay.com/ws/eBayISAPI.dll?SignIn", title: "Sign in", heading: "", hasTable: false, bodyHead: "" })).toBe("signin");
    expect(P.classifyPage({ url: "https://www.ebay.co.uk/x", title: "Sign in or register", heading: "", hasTable: false, bodyHead: "" })).toBe("signin");
  });
  it("satışsız ilan sayfası (boş tablo, başlık yalnız title'da) → history", () => {
    expect(P.classifyPage({ url: base.url, title: "Item Purchase History", heading: "", hasTable: true, bodyHead: "" })).toBe("history");
  });
  it("tanınmayan sayfa", () => {
    expect(P.classifyPage({ url: "https://www.ebay.com/", title: "Electronics, Cars & more | eBay", heading: "", hasTable: false, bodyHead: "hello" })).toBe("unknown");
  });
});

describe("extension manifest", () => {
  it("signin sayfasını okuma izni var (yoksa oturum kapanınca 'sayfa okunamadı' yazar)", () => {
    const manifest = JSON.parse(readFileSync("ebay-sales-extension/manifest.json", "utf8"));
    expect(manifest.host_permissions).toEqual(expect.arrayContaining(["https://signin.ebay.com/*", "https://signin.ebay.co.uk/*"]));
  });
});
