import { describe, expect, it } from "vitest";
import {
  aboutTextToHtml,
  buildAboutFallback,
  buildFaqPage,
  buildRefundPolicy,
  buildShippingPolicy,
  storeSetupInputSchema,
  type StoreSetupInput,
} from "@/lib/shopify/store-setup";

const input: StoreSetupInput = {
  storeName: "Breezy Home",
  supportEmail: "help@breezy.example",
  niche: "home gadgets",
  processingDaysMax: 3,
  deliveryDaysMin: 7,
  deliveryDaysMax: 15,
  returnWindowDays: 30,
  returnShippingPaidBy: "customer",
};

describe("policy templates", () => {
  it("fill the seller's real numbers", () => {
    const refund = buildRefundPolicy(input);
    expect(refund).toContain("30 days");
    expect(refund).toContain("help@breezy.example");
    expect(refund).toContain("paid by the customer");
    expect(buildRefundPolicy({ ...input, returnShippingPaidBy: "store" })).toContain("We cover the return shipping cost");

    const shipping = buildShippingPolicy(input);
    expect(shipping).toContain("1–3 business days");
    expect(shipping).toContain("7–15 business days");
    expect(shipping).toContain("25 business days"); // kayıp paket eşiği = en fazla teslimat + 10
  });

  it("escape seller input so no HTML/script reaches the storefront", () => {
    const evil = { ...input, storeName: `<script>alert(1)</script>`, niche: `<img src=x onerror=alert(1)>` };
    for (const html of [buildRefundPolicy(evil), buildShippingPolicy(evil), buildAboutFallback(evil), buildFaqPage(evil)]) {
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<img");
    }
  });

  it("never promise free or fast shipping", () => {
    const all = buildShippingPolicy(input) + buildFaqPage(input);
    expect(all).not.toMatch(/free shipping|fast shipping/i);
  });
});

describe("aboutTextToHtml", () => {
  it("turns paragraphs into escaped HTML", () => {
    expect(aboutTextToHtml("Hello & welcome.\n\nWe sell <useful> things.")).toBe(
      "<p>Hello &amp; welcome.</p><p>We sell &lt;useful&gt; things.</p>"
    );
  });

  it("rejects invented facts so the template is used instead", () => {
    expect(aboutTextToHtml("Founded in 2015, we have served 10,000+ happy customers.")).toBeNull();
    expect(aboutTextToHtml("Award-winning products.")).toBeNull();
    expect(aboutTextToHtml("A family-owned shop based in Austin.")).toBeNull();
    expect(aboutTextToHtml("Enjoy hassle-free returns.")).toBeNull();
    expect(aboutTextToHtml("Loved by thousands.")).toBeNull();
    expect(aboutTextToHtml("   ")).toBeNull();
  });
});

describe("storeSetupInputSchema", () => {
  it("rejects an inverted delivery range and bad emails", () => {
    expect(storeSetupInputSchema.safeParse({ ...input, deliveryDaysMin: 20, deliveryDaysMax: 10 }).success).toBe(false);
    expect(storeSetupInputSchema.safeParse({ ...input, supportEmail: "nope" }).success).toBe(false);
    expect(storeSetupInputSchema.safeParse(input).success).toBe(true);
  });
});
