import { describe, expect, it } from "vitest";
import { missingAddressFields, normalizeAddress, parseEtsyOrders, shapeOf } from "@/lib/etsy/order-parse";
import { buildShipmentRequest, readPriceOptions } from "@/lib/shiptomore";

const nested = {
  orders: [
    {
      order_id: 3412345678,
      order_date: 1764800000,
      buyer: { name: "Jane Doe" },
      payment: { cost_breakdown: { total_cost: { amount: 2599, divisor: 100, currency_code: "USD" } } },
      fulfillment: {
        to_address: {
          name: "Jane Doe",
          first_line: "12 Oak St",
          second_line: "Apt 4",
          city: "Austin",
          state: "TX",
          zip: "73301",
          country_iso: "us",
        },
      },
      transactions: [
        { listing_id: 98765, title: "Crochet Bunny Keychain", quantity: 2, product: { image_url_570xN: "https://i.etsystatic.com/a.jpg" } },
      ],
    },
  ],
};

const flat = {
  data: {
    receipts: [
      {
        receipt_id: "2223334445",
        buyer_name: "Max Muster",
        grandtotal: { amount: 1800, divisor: 100, currency_code: "EUR" },
        shipping_details: { name: "Max Muster", address_line1: "Hauptstr. 5", city: "Berlin", postal_code: "10115", country_code: "DE" },
        transactions: [{ title: "3D Planter", image_url: "http://insecure/x.jpg" }],
      },
      { receipt_id: "2223334445", transactions: [{ title: "dup" }] },
    ],
  },
};

describe("parseEtsyOrders", () => {
  it("reads a nested order with address, money and item", () => {
    const [o] = parseEtsyOrders(nested);
    expect(o).toMatchObject({
      receiptId: "3412345678",
      buyerName: "Jane Doe",
      total: 25.99,
      currency: "USD",
      productTitle: "Crochet Bunny Keychain",
      productImage: "https://i.etsystatic.com/a.jpg",
      listingId: "98765",
      quantity: 2,
    });
    expect(o.address).toMatchObject({ street: "12 Oak St", street2: "Apt 4", city: "Austin", zip: "73301", country: "US" });
    expect(o.orderedAt?.getUTCFullYear()).toBe(2025);
  });

  it("reads another field naming and keeps one row per order", () => {
    const orders = parseEtsyOrders(flat);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ receiptId: "2223334445", total: 18, currency: "EUR", productTitle: "3D Planter" });
    expect(orders[0].address?.country).toBe("DE");
    // http görsel kabul edilmez
    expect(orders[0].productImage).toBeNull();
  });

  it("ignores junk and things that are not orders", () => {
    expect(parseEtsyOrders(null)).toEqual([]);
    expect(parseEtsyOrders({ order_id: "abc", title: "x" })).toEqual([]);
    expect(parseEtsyOrders({ order_id: 12345, nothing: true })).toEqual([]);
  });
});

describe("addresses", () => {
  it("lists what is missing for a label", () => {
    expect(missingAddressFields(null)).toEqual(["adres"]);
    const a = normalizeAddress({ first_line: "1 Rd", city: "X", zip: "1", country: "Turkey" });
    expect(missingAddressFields(a)).toEqual(["alıcı adı", "ülke"]);
  });

  it("keeps only the shape of the data, never the values", () => {
    const shape = JSON.stringify(shapeOf(nested));
    expect(shape).toContain("to_address");
    expect(shape).not.toContain("Jane");
    expect(shape).not.toContain("Oak");
  });
});

describe("ShipToMore", () => {
  it("sorts valid price options cheapest first", () => {
    const opts = readPriceOptions({
      data: [
        { provider_slug: "ups", service_slug: "x5", price: 20, currency: "usd" },
        { provider_slug: "ups", service_slug: "x1", price: 12.5, currency: "USD" },
        { provider_slug: "", service_slug: "bad", price: 1, currency: "USD" },
        { provider_slug: "fedex", service_slug: "y", price: 0, currency: "USD" },
      ],
    });
    expect(opts.map((o) => o.service)).toEqual(["x1", "x5"]);
    expect(readPriceOptions(null)).toEqual([]);
  });

  it("builds a shipment with fallbacks for missing email/phone and EU codes", () => {
    const address = normalizeAddress({ name: "Max", first_line: "Hauptstr. 5", city: "Berlin", zip: "10115", country_code: "DE" })!;
    const body = buildShipmentRequest({
      reference: "ord1",
      option: { provider: "ups", service: "x1" },
      address,
      parcel: { weightKg: 0.3, lengthCm: 20, widthCm: 15, heightCm: 10 },
      description: "3D Planter",
      valueUsd: 18,
      quantity: 2,
      sku: "LEAN-abc",
      fallbackEmail: "ops@example.com",
      fallbackPhone: "+900000000000",
    });
    expect(body).toMatchObject({ receiver_country_code: "DE", receiver_email: "ops@example.com", receiver_phone: "+900000000000", shipment_type: "retail" });
    const line = (body.product_lines as Record<string, unknown>[])[0];
    expect(line).toMatchObject({ qty: 2, unit_price: 9, origin_country_code: "TR", sku: "LEAN-abc", manufacturer_code: "HANDMADE-TR" });
  });
});
