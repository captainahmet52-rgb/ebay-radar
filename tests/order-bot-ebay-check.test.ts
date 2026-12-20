import { describe, expect, it } from "vitest";
import { decideEbayOrder, mergeShipTo, type PurchaseOrderView } from "@/lib/order-bot/ebay-check";
import { parseBotMarket } from "@/lib/order-bot/market";

const ok = (over: Partial<PurchaseOrderView> = {}): PurchaseOrderView => ({
  paymentStatus: "PAID",
  cancelState: "NONE_REQUESTED",
  fulfillmentStatus: "NOT_STARTED",
  lineItemCount: 1,
  lineItems: [{ legacyItemId: "L1", quantity: 1 }],
  shipTo: { name: "Ann Lee", line1: "1 High St", zip: "SW1A 1AA", country: "GB" },
  ...over,
});
const ctx = { listingId: "L1" };

describe("parseBotMarket", () => {
  it("yalnız US/UK kabul eder; varsayılan YOK", () => {
    expect(parseBotMarket("US")).toBe("US");
    expect(parseBotMarket("UK")).toBe("UK");
    for (const v of [undefined, null, "", "us", "DE", 1, {}]) expect(parseBotMarket(v)).toBeNull();
  });
});

describe("decideEbayOrder", () => {
  it("her şey temizse ok", () => {
    expect(decideEbayOrder(ok(), ctx).kind).toBe("ok");
  });
  it("cancelState alanı yoksa NONE_REQUESTED sayılır", () => {
    expect(decideEbayOrder(ok({ cancelState: undefined }), ctx).kind).toBe("ok");
  });
  it("ödeme PENDING → wait", () => {
    expect(decideEbayOrder(ok({ paymentStatus: "PENDING" }), ctx).kind).toBe("wait");
  });
  it("2 adet / birden çok kalem / adet okunamadı → hand", () => {
    const two = decideEbayOrder(ok({ lineItems: [{ legacyItemId: "L1", quantity: 2 }] }), ctx);
    expect(two).toMatchObject({ kind: "hand" });
    expect((two as { reason: string }).reason).toContain("2 adet");
    expect(decideEbayOrder(ok({ lineItemCount: 2, lineItems: [{ quantity: 1 }, { quantity: 1 }] }), ctx).kind).toBe("hand");
    expect(decideEbayOrder(ok({ lineItems: [{ legacyItemId: "L1" }] }), ctx).kind).toBe("hand");
    expect(decideEbayOrder(ok({ lineItemCount: 0, lineItems: [] }), ctx).kind).toBe("hand");
  });
  it("iptal istenmiş / iptal / iade / başarısız ödeme / kargolanmış / bilinmeyen durum → hand", () => {
    for (const over of [
      { cancelState: "CANCEL_REQUESTED" },
      { cancelState: "CANCELED" },
      { cancelState: "ABC" },
      { paymentStatus: "FAILED" },
      { paymentStatus: "FULLY_REFUNDED" },
      { paymentStatus: "PARTIALLY_REFUNDED" },
      { paymentStatus: undefined },
      { fulfillmentStatus: "FULFILLED" },
      { fulfillmentStatus: "IN_PROGRESS" },
      { fulfillmentStatus: undefined },
    ] as Partial<PurchaseOrderView>[]) {
      expect(decideEbayOrder(ok(over), ctx).kind, JSON.stringify(over)).toBe("hand");
    }
  });
  it("iptal isteği ödeme bekleme durumundan ÖNCE gelir (pending + iptal = hand)", () => {
    expect(decideEbayOrder(ok({ paymentStatus: "PENDING", cancelState: "CANCEL_REQUESTED" }), ctx).kind).toBe("hand");
  });
  it("ilan numarası farklıysa hand; biri yoksa karşılaştırma atlanır", () => {
    expect(decideEbayOrder(ok({ lineItems: [{ legacyItemId: "OTHER", quantity: 1 }] }), ctx).kind).toBe("hand");
    expect(decideEbayOrder(ok({ lineItems: [{ quantity: 1 }] }), ctx).kind).toBe("ok");
    expect(decideEbayOrder(ok(), { listingId: null }).kind).toBe("ok");
  });
  it("adres alanı eksikse hand", () => {
    expect(decideEbayOrder(ok({ shipTo: { name: "A", line1: "x", zip: "", country: "GB" } }), ctx).kind).toBe("hand");
    expect(decideEbayOrder(ok({ shipTo: undefined }), ctx).kind).toBe("hand");
  });
});

describe("mergeShipTo", () => {
  const db = { name: "Ann Lee", line1: "1 High St", line2: null, city: "London", state: null, zip: "SW1A 1AA", country: "GB", phone: null };
  it("aynıysa changed=false (boşluk/büyük-küçük harf farkı sayılmaz)", () => {
    const r = mergeShipTo(db, { name: " ann  lee", line1: "1 high st", city: "LONDON", zip: "sw1a 1aa", country: "gb" });
    expect(r.changed).toBe(false);
  });
  it("farklıysa adres TAMAMEN eBay'den gelir: eski daire/şehir/eyalet yeni adrese yapışmaz; yalnız telefon DB'den kalabilir", () => {
    const old = { ...db, line2: "Flat 4", city: "Leeds", state: "West Yorks", phone: "0123" };
    const r = mergeShipTo(old, { name: "Ann Lee", line1: "2 Low Rd", zip: "N1 9GU", country: "GB", city: "London" });
    expect(r.changed).toBe(true);
    expect(r.shipTo).toEqual({ name: "Ann Lee", line1: "2 Low Rd", line2: null, city: "London", state: null, zip: "N1 9GU", country: "GB", phone: "0123" });
  });
  it("eBay'de line2 yoksa ve DB'de varsa: değişmiş sayılır, line2 null olur", () => {
    const r = mergeShipTo({ ...db, line2: "Flat 4" }, { name: "Ann Lee", line1: "1 High St", city: "London", zip: "SW1A 1AA", country: "GB" });
    expect(r.changed).toBe(true);
    expect(r.shipTo.line2).toBeNull();
  });
});
