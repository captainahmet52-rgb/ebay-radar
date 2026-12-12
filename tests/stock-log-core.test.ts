import { describe, test, expect } from "vitest";
import {
  eventsForPause,
  eventsForActive,
  isStockPauseReason,
  EVENT_FILTERS,
  type PollListing,
} from "@/lib/listing-events-core";

const mk = (over: Partial<PollListing> = {}): PollListing => ({
  id: "l1",
  userId: "u1",
  ebayAccountId: "a1",
  status: "active",
  currentPrice: 20,
  currentQty: 2,
  ebayListingId: "1234",
  ...over,
});

describe("isStockPauseReason", () => {
  test("yalnız stok sebepleri", () => {
    expect(isStockPauseReason("out_of_stock")).toBe(true);
    expect(isStockPauseReason("low_stock")).toBe(true);
    expect(isStockPauseReason("price_spike")).toBe(false);
    expect(isStockPauseReason("floor")).toBe(false);
    expect(isStockPauseReason(null)).toBe(false);
  });
});

describe("eventsForPause", () => {
  test("stok bitti → aktif ve yayında listeler için out_of_stock (eski adet → 0)", () => {
    const rows = eventsForPause("p1", [mk(), mk({ id: "l2", status: "paused" }), mk({ id: "l3", ebayListingId: null })], "out_of_stock");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ listingId: "l1", productId: "p1", type: "out_of_stock", oldValue: 2, newValue: 0, detail: "out_of_stock" });
  });
  test("fiyat sıçraması / taban → olay yok", () => {
    expect(eventsForPause("p1", [mk()], "price_spike")).toEqual([]);
    expect(eventsForPause("p1", [mk()], "floor")).toEqual([]);
    expect(eventsForPause("p1", [mk()], null)).toEqual([]);
  });
});

describe("eventsForActive", () => {
  test("anlamlı fiyat artışı → price_up (eski/yeni)", () => {
    const rows = eventsForActive("p1", [{ listing: mk(), newPrice: 25, priceSignificant: true }], null, 2);
    expect(rows).toEqual([
      { userId: "u1", ebayAccountId: "a1", listingId: "l1", productId: "p1", type: "price_up", oldValue: 20, newValue: 25, detail: null },
    ]);
  });
  test("fiyat düşüşü → price_down", () => {
    const [r] = eventsForActive("p1", [{ listing: mk(), newPrice: 15, priceSignificant: true }], null, 2);
    expect(r.type).toBe("price_down");
  });
  test("önemsiz fark (histerezis altı) → olay yok", () => {
    expect(eventsForActive("p1", [{ listing: mk(), newPrice: 20.1, priceSignificant: false }], null, 2)).toEqual([]);
  });
  test("eski fiyat yok / taslak ilan → olay yok", () => {
    expect(eventsForActive("p1", [{ listing: mk({ currentPrice: null }), newPrice: 20, priceSignificant: true }], null, 2)).toEqual([]);
    expect(eventsForActive("p1", [{ listing: mk({ ebayListingId: null }), newPrice: 30, priceSignificant: true }], null, 2)).toEqual([]);
  });
  test("aynı fiyat → olay yok", () => {
    expect(eventsForActive("p1", [{ listing: mk(), newPrice: 20, priceSignificant: true }], null, 2)).toEqual([]);
  });
  test("duraklatılmış liste + önceki sebep stok → back_in_stock (+ fiyat değiştiyse price olayı da)", () => {
    const rows = eventsForActive("p1", [{ listing: mk({ status: "paused", currentQty: 0 }), newPrice: 22, priceSignificant: true }], "out_of_stock", 2);
    expect(rows.map((r) => r.type)).toEqual(["price_up", "back_in_stock"]);
    expect(rows[1]).toMatchObject({ oldValue: 0, newValue: 2 });
  });
  test("önceki sebep stok değilse (ör. fiyat sıçraması) back_in_stock yok", () => {
    const rows = eventsForActive("p1", [{ listing: mk({ status: "paused" }), newPrice: 20, priceSignificant: false }], "price_spike", 2);
    expect(rows).toEqual([]);
  });
});

describe("EVENT_FILTERS", () => {
  test("çipler beklenen türlere bağlı", () => {
    expect(EVENT_FILTERS.price).toEqual(["price_up", "price_down"]);
    expect(EVENT_FILTERS.back).toEqual(["back_in_stock"]);
    expect(EVENT_FILTERS.out).toContain("out_of_stock");
    expect(EVENT_FILTERS.all).toContain("limit_block");
  });
});
