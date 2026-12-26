import { describe, expect, it } from "vitest";
import { csvDay, csvDownload, parseCsv, toCsv } from "@/lib/csv";
import { extractAsins, extractPairs } from "@/lib/asin-csv";

describe("csv", () => {
  it("BOM, formül koruması, tırnak ve ondalık virgül", () => {
    const out = toCsv(["a", "b"], [["=1+1", 'x;"y"'], [-2.5, null]]);
    expect(out).toBe('\uFEFFa;b\r\n\'=1+1;"x;""y"""\r\n-2,5;\r\n');
    expect(parseCsv(out)).toEqual([["a", "b"], ["'=1+1", 'x;"y"'], ["-2,5", ""]]);
  });
  it("uzun numara Excel'de bozulmasın: gidiş-dönüş", () => {
    const out = toCsv(["no", "takip", "kisa", "metin"], [["398123456789", "9400111899223100000000", "1234567890", '="398123456789"']]);
    expect(out).toContain('"=""398123456789""";"=""9400111899223100000000""";1234567890;');
    expect(parseCsv(out)[1]).toEqual(["398123456789", "9400111899223100000000", "1234567890", '\'="398123456789"']);
    expect(extractPairs(toCsv(["eBay ilan no", "ASIN"], [["398123456789", "B08N5WRWNW"]])).pairs).toEqual([{ itemId: "398123456789", asin: "B08N5WRWNW" }]);
  });
  it("sayfaları imleçle akıtır, BOM/başlık bir kez", async () => {
    const seen: (string | undefined)[] = [];
    const res = csvDownload("x", ["h"], async (cursor) => {
      seen.push(cursor);
      return Array.from({ length: cursor ? 1 : 1000 }, (_, i) => ({ id: `${cursor ?? "a"}${i}`, cells: ["v"] }));
    });
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
    expect(seen).toEqual([undefined, "a999"]);
    expect(text.split("\uFEFF")).toHaveLength(2);
    expect(parseCsv(text)).toHaveLength(1002);
  });
});

describe("extractAsins", () => {
  it("kelimeleri ASIN sanmaz", () => {
    expect(extractAsins("automotive accessory B08N5WRWNW")).toEqual(["B08N5WRWNW"]);
  });
  it("satır, virgül, adres, küçük harf", () => {
    expect(extractAsins("b08n5wrwnw, 030640615X\nhttps://www.amazon.com/x/dp/B07XYZ123A?pd=B000000000\namazon.de/gp/product/B000000001")).toEqual([
      "B08N5WRWNW", "030640615X", "B07XYZ123A", "B000000001",
    ]);
  });
  it("ASIN sütunu varsa yalnız o sütun", () => {
    expect(extractAsins("SKU;ASIN\nB000000009;B08N5WRWNW")).toEqual(["B08N5WRWNW"]);
  });
});

describe("extractPairs", () => {
  it("esnek başlık, çelişen ilan atlanır", () => {
    const r = extractPairs("eBay İlan No;ASIN\n123456789012;B08N5WRWNW\n223456789012;B000000001\n223456789012;B000000002\nabc;B000000003");
    expect(r).toEqual({ pairs: [{ itemId: "123456789012", asin: "B08N5WRWNW" }], invalid: 3 });
  });
  it("başlıksız satırlar", () => {
    expect(extractPairs("x,123456789012,B08N5WRWNW").pairs).toEqual([{ itemId: "123456789012", asin: "B08N5WRWNW" }]);
  });
});

it("csvDay Türkiye gününü yazar (UTC değil)", () => {
  expect(csvDay(new Date("2026-12-26T22:30:00Z"))).toBe("2026-12-27");
});
