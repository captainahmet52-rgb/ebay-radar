import { describe, expect, it } from "vitest";
import { normalizeExtensionStock } from "@/lib/scanner/normalize";

describe("extension stock normalization", () => {
  it("reads price and in-stock text", () => {
    const r = normalizeExtensionStock({ asin: "B000TEST01", priceText: "$24.99", availabilityText: "In Stock", hasBuyBox: true });
    expect(r).toMatchObject({ price: 24.99, stockStatus: "in_stock" });
  });

  it("detects low stock with quantity", () => {
    const r = normalizeExtensionStock({ asin: "B000TEST01", priceText: "$9.50", availabilityText: "Only 3 left in stock - order soon.", hasBuyBox: true });
    expect(r).toMatchObject({ stockStatus: "low", stockQty: 3 });
  });

  it("treats currently unavailable as out", () => {
    const r = normalizeExtensionStock({ asin: "B000TEST01", availabilityText: "Currently unavailable.", hasBuyBox: false });
    expect(r.stockStatus).toBe("out");
  });

  it("no buy box and no price with only other sellers is out", () => {
    const r = normalizeExtensionStock({ asin: "B000TEST01", hasBuyBox: false, buyingChoicesOnly: true });
    expect(r.stockStatus).toBe("out");
  });

  it("in stock without a readable price is unknown", () => {
    const r = normalizeExtensionStock({ asin: "B000TEST01", availabilityText: "In Stock", hasBuyBox: true });
    expect(r.stockStatus).toBe("unknown");
  });

  it("parses UK pound prices", () => {
    const r = normalizeExtensionStock({ asin: "B000TEST01", priceText: "£1,024.50", availabilityText: "In stock", hasBuyBox: true });
    expect(r.price).toBe(1024.5);
  });

  it("missing product page is out", () => {
    expect(normalizeExtensionStock({ asin: "B000TEST01", hasBuyBox: false, notFound: true }).stockStatus).toBe("out");
  });

  it("passes Prime flag only when the extension reports it", () => {
    const base = { asin: "B000TEST01", priceText: "$24.99", availabilityText: "In Stock", hasBuyBox: true };
    expect(normalizeExtensionStock({ ...base, isPrime: true })).toMatchObject({ isPrime: true });
    expect(normalizeExtensionStock({ ...base, isPrime: false })).toMatchObject({ isPrime: false });
    expect(normalizeExtensionStock(base)).not.toHaveProperty("isPrime");
  });
});
