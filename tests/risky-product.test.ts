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


  it.each([
    "SKYOAK Evolved Folding Reading Glasses",
    "Blue Light Reading Glasses Women +1.50",
    "Readers Glasses 3 Pack Spring Hinge",
    "Foster Grant +1.5 Readers Square",
    "Compact Magnetic 2.25 Diopter Readers",
    "Daily Disposable Contact Lenses 30 Pack",
    "Prescription Glasses Titanium Frame",
    "Prescription Eyeglasses Men Round",
  ])("gözlük/lens tıbbi cihaz: %s", (title) => {
    expect(riskyProductReason({ title })).not.toBeNull();
  });

  it("gözlük kategorisi yakalanır", () => {
    expect(riskyProductReason({ title: "Item", categoryPath: "Health & Beauty > Vision Care > Reading Glasses" })).toContain("kategori");
    expect(riskyProductReason({ title: "Item", categoryPath: "Health & Beauty > Vision Care > Contact Lenses" })).toContain("kategori");
  });

  it.each([
    "Polarized Sunglasses Men Driving UV400",
    "Reading Glasses Case Hard Shell Zipper",
    "Eyeglass Case Soft Pouch",
    "Contact Lens Case Travel Kit",
    "Drinking Glasses Set of 6 Tumblers",
    "Wine Glasses Crystal 4 Pack",
    "Magnifying Glass Reading Lamp",
    "USB 3.0 SD Card Readers",
    "RFID 2 Readers Door Access",
    "Safety Glasses Clear Lens Anti Fog",
  ])("gözlük benzeri masum ürün geçer: %s", (title) => {
    expect(riskyProductReason({ title })).toBeNull();
  });

  it.each([
    "Alpha Lipoic Acid 200 mg, 60 Capsules",
    "Pure Encapsulations Magnesium Glycinate 180 Capsules",
    "Hydrocortisone Ointment 1 oz",
    "Vitamin D3 5000 IU",
    "Biotin 10,000mcg Hair Growth",
    "Turmeric Curcumin 120 Vegetarian Capsules",
    "Milk Thistle 90 Count Veggie Caplets",
    "Ashwagandha 60 ct Vcaps",
    "Vitamin C 2000 mg",
    "Melatonin Sleep Aid",
  ])("takviye/ilaç başlıktan yakalanır: %s", (title) => {
    expect(riskyProductReason({ title })).toContain("başlıkta");
  });

  it.each([
    "MG ZS Car Floor Mats",
    "Car Floor Mats 2020 MG ZS",
    "10 inch Android Tablet Case",
    "Dishwasher Tablets 60 Count",
    "Time Capsule Keepsake Box",
    "Vitamix Blender Container",
  ])("takviyeye benzeyen masum ürün geçer: %s", (title) => {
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
