import { describe, expect, it } from "vitest";
import { riskyProductReason } from "@/lib/risky-product";

describe("riskyProductReason", () => {
  it("gıda: kategori yolu baby olsa da başlıktan yakalar", () => {
    const reason = riskyProductReason({
      title: "Spicy Premium Fermented Kimchi Napa Cabbage [ FUN SIZE Pouch Pack of 8] (Gluten Free / KETO / Vegan)",
      categoryPath: "Other Baby > Baby",
    });
    expect(reason).toContain("başlıkta");
    expect(riskyProductReason({ title: "Kimchi 8 pack" })).toContain("kimchi");
  });

  it("diş malzemesi başlıktan yakalanır", () => {
    expect(riskyProductReason({ title: "Zinc Oxide Eugenol Dental Cement Kit | Instant Tooth Repair" })).not.toBeNull();
  });

  it.each([
    "Food & Beverages > Snacks",
    "Business & Industrial > Medical, Lab & Dental Supplies > Dental",
    "Business & Industrial > Healthcare, Lab & Dental > Dental Supplies",
    "Health & Beauty > Vitamins & Dietary Supplements > Probiotics",
    "Health & Beauty > Vitamins & Lifestyle Supplements",
  ])("kategori yolu yakalanır: %s", (categoryPath) => {
    expect(riskyProductReason({ title: "Item", categoryPath })).toContain("kategori");
  });

  it.each([
    "Food Storage Containers with Lids",
    "Dog Food Bowl Stainless Steel",
    "Vitamin Organizer Pill Box",
    "Silicone Collapsible Kitchen Funnel",
    "Shipping Labels 200 Sheets",
    "Spice Rack Organizer",
    "Dental Floss Holder Stand",
    "Surgical Stainless Steel Earrings",
  ])("masum ürün geçer: %s", (title) => {
    expect(riskyProductReason({ title })).toBeNull();
  });

  it("masum kategori yolu geçer (Food Storage, Kitchen)", () => {
    expect(
      riskyProductReason({ title: "Container Set", categoryPath: "Home & Garden > Kitchen, Dining & Bar > Food Storage" })
    ).toBeNull();
  });

  it("boş girdi güvenli", () => {
    expect(riskyProductReason({})).toBeNull();
    expect(riskyProductReason({ title: null, categoryPath: null })).toBeNull();
  });
});
