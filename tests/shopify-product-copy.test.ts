import { describe, expect, it } from "vitest";
import {
  buildProductCopyPrompt,
  cleanSupplierTitle,
  parseProductCopy,
  readStoredCopy,
  renderDescriptionHtml,
  toShopifyFields,
  truncateAtWord,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  TITLE_MAX,
  type ProductCopy,
} from "@/lib/shopify/product-copy";

const copy: ProductCopy = {
  title: "Portable Neck Fan",
  intro: "Beat the summer heat hands-free wherever you go.",
  bullets: ["Hands-free cooling — wear it around your neck", "USB rechargeable — no batteries", "Quiet bladeless design"],
  details: "Great for commutes, workouts and outdoor events.",
  seoTitle: "Portable Neck Fan – Hands-Free Cooling",
  seoDescription: "Stay cool anywhere with a rechargeable, bladeless portable neck fan.",
  tags: ["neck fan", "portable fan", "summer"],
  productType: "Portable Fan",
};

describe("cleanSupplierTitle", () => {
  it("removes supplier sales noise", () => {
    expect(cleanSupplierTitle("2024 New Hot Sale Portable Neck Fan USB Rechargeable Free Shipping")).toBe(
      "Portable Neck Fan USB Rechargeable"
    );
  });

  it("removes marketplace names and separators", () => {
    expect(cleanSupplierTitle("Dropshipping LED Desk Lamp | Wholesale, AliExpress")).toBe("LED Desk Lamp");
  });

  it("softens shouting words but keeps short acronyms", () => {
    expect(cleanSupplierTitle("MAGNETIC USB Cable")).toBe("Magnetic USB Cable");
  });

  it("caps the length at a word boundary", () => {
    const long = "Portable Rechargeable Bladeless Neck Fan With Three Speeds And Quiet Motor For Travel Office Sports";
    const out = cleanSupplierTitle(long);
    expect(out.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(long.startsWith(out)).toBe(true);
  });

  it("keeps numbers, sizes and words that are part of the product name", () => {
    expect(cleanSupplierTitle("Power Bank 2000 mAh Portable Charger")).toBe("Power Bank 2000 mAh Portable Charger");
    expect(cleanSupplierTitle("LED Strip 12/24V Black/White")).toBe("LED Strip 12/24V Black/White");
    expect(cleanSupplierTitle("Car Mat Hot Rod Style New Design")).toBe("Car Mat Hot Rod Style New Design");
  });

  it("does not leave leading separators behind", () => {
    expect(cleanSupplierTitle("2024 New - Portable Neck Fan")).toBe("Portable Neck Fan");
    expect(cleanSupplierTitle("Hot Sale | Neck Fan / Cooler")).toBe("Neck Fan Cooler");
  });

  it("falls back to the raw title when everything is noise", () => {
    expect(cleanSupplierTitle("2024 New Hot")).toBe("2024 New Hot");
  });
});

describe("truncateAtWord", () => {
  it("leaves short text alone and never cuts mid-word", () => {
    expect(truncateAtWord("  short   text ", 20)).toBe("short text");
    expect(truncateAtWord("alpha beta gamma delta", 12)).toBe("alpha beta");
  });
});

describe("renderDescriptionHtml", () => {
  it("renders intro, bullet list and details", () => {
    expect(renderDescriptionHtml(copy)).toBe(
      "<p>Beat the summer heat hands-free wherever you go.</p>" +
        "<ul><li>Hands-free cooling — wear it around your neck</li><li>USB rechargeable — no batteries</li>" +
        "<li>Quiet bladeless design</li></ul><p>Great for commutes, workouts and outdoor events.</p>"
    );
  });

  it("escapes model output so no HTML/script reaches the storefront", () => {
    const html = renderDescriptionHtml({ ...copy, intro: `<script>alert("x")</script> & 'more'` });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;more&#39;");
  });
});

describe("parseProductCopy", () => {
  const json = (over: Partial<ProductCopy> = {}) => JSON.stringify({ ...copy, ...over });

  it("parses JSON wrapped in a code block", () => {
    expect(parseProductCopy("```json\n" + json() + "\n```").title).toBe("Portable Neck Fan");
  });

  it("clamps lengths to Shopify/SEO limits and cleans tags and bullets", () => {
    const out = parseProductCopy(
      json({
        title: "word ".repeat(40),
        seoTitle: "seo ".repeat(40),
        seoDescription: "desc ".repeat(60),
        tags: ["#Neck Fan", "neck fan", "Summer, Cooling", "x"],
        bullets: ["• First benefit here", "- Second benefit", "✅ Third benefit"],
      })
    );
    expect(out.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(out.seoTitle.length).toBeLessThanOrEqual(SEO_TITLE_MAX);
    expect(out.seoDescription.length).toBeLessThanOrEqual(SEO_DESCRIPTION_MAX);
    expect(out.tags).toEqual(["neck fan", "summer cooling"]);
    expect(out.bullets).toEqual(["First benefit here", "Second benefit", "Third benefit"]);
  });

  it("rejects shipping promises and medical claims (retried, then falls back)", () => {
    expect(() => parseProductCopy(json({ details: "Free shipping on every order today." }))).toThrow(/Riskli/);
    expect(() => parseProductCopy(json({ bullets: [...copy.bullets, "Ships in 3 days from US"] }))).toThrow(/Riskli/);
    expect(() => parseProductCopy(json({ intro: "This massager cures back pain fast for everyone." }))).toThrow(/Riskli/);
  });

  it("rejects guarantees and warranties", () => {
    expect(() => parseProductCopy(json({ details: "Satisfaction guaranteed or your money back." }))).toThrow(/Riskli/);
    expect(() => parseProductCopy(json({ details: "Comes with a 1-year warranty for peace of mind." }))).toThrow(/Riskli/);
  });

  it("does not flag ordinary product wording", () => {
    for (const details of [
      "A healthy snack treat bowl for dogs and cats.",
      "Ships in 2 sizes so it fits small and large rooms.",
      "Delivered in 3 colors to match any style at home.",
      "Heal your style with a fresh look for every season.",
    ]) {
      expect(() => parseProductCopy(json({ details }))).not.toThrow();
    }
  });

  it("trims extra bullets instead of failing, and drops too-short ones", () => {
    const bullets = ["✓ Fast", "One benefit", "Two benefit", "Three benefit", "Four benefit", "Five benefit", "Six benefit", "Seven benefit"];
    const out = parseProductCopy(json({ bullets }));
    expect(out.bullets).toEqual(bullets.slice(1, 7));
    // Depoya yazılan kopya okunurken de geçerli (yeniden ücretli üretim yok)
    expect(readStoredCopy(out)).toEqual(out);
  });

  it("rejects malformed output", () => {
    expect(() => parseProductCopy("no json here")).toThrow();
    expect(() => parseProductCopy(json({ bullets: ["only one"] }))).toThrow();
  });
});

describe("toShopifyFields", () => {
  it("sends the full AI copy when available", () => {
    expect(toShopifyFields("raw", copy)).toMatchObject({
      title: "Portable Neck Fan",
      seo: { title: copy.seoTitle, description: copy.seoDescription },
      tags: copy.tags,
      productType: "Portable Fan",
    });
  });

  it("falls back to the cleaned supplier title only", () => {
    expect(toShopifyFields("2024 New Portable Neck Fan", null)).toEqual({ title: "Portable Neck Fan" });
  });
});

describe("readStoredCopy", () => {
  it("accepts a stored copy and rejects junk so it is regenerated", () => {
    expect(readStoredCopy(copy)).toEqual(copy);
    expect(readStoredCopy(null)).toBeNull();
    expect(readStoredCopy({ title: "x" })).toBeNull();
  });
});

describe("buildProductCopyPrompt", () => {
  it("includes the product data and the no-invention rule", () => {
    const p = buildProductCopyPrompt({ title: "Neck Fan USB", category: "Fans" });
    expect(p).toContain("Supplier title: Neck Fan USB");
    expect(p).toContain("Category: Fans");
    expect(p).toMatch(/Do NOT invent specs/);
  });
});
