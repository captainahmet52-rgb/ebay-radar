import { describe, it, expect } from "vitest";
import { ownAddressSchema, ownLocationKey, buildOwnLocation } from "@/lib/ebay/own-address";

describe("own address", () => {
  it("trims fields, derives country from marketplace, and uppercases US state", () => {
    expect(ownAddressSchema("EBAY_US").parse({ addressLine1: "  10 Main St ", city: " Boston ", stateOrProvince: "ma", postalCode: "02110" }))
      .toEqual({ addressLine1: "10 Main St", city: "Boston", stateOrProvince: "MA", postalCode: "02110", country: "US" });
  });
  it("rejects invalid postal/state and control characters", () => {
    expect(() => ownAddressSchema("EBAY_US").parse({ city: "Boston", stateOrProvince: "Massachusetts", postalCode: "0211", country: "US" })).toThrow();
    expect(ownAddressSchema("EBAY_GB").parse({ city: "London\n", stateOrProvince: "", postalCode: "SW1A 1AA" }).city).toBe("London");
    expect(() => ownAddressSchema("EBAY_GB").parse({ city: "Lon\ndon", stateOrProvince: "", postalCode: "SW1A 1AA" })).toThrow();
  });
  it("has a stable address key within eBay's 36 character limit", () => {
    const address = ownAddressSchema("EBAY_DE").parse({ city: "Berlin", stateOrProvince: "", postalCode: "10115" });
    expect(ownLocationKey(address)).toBe(ownLocationKey(address));
    expect(ownLocationKey(address)).toMatch(/^LEAN-OWN-[a-f0-9]{12}$/);
    expect(ownLocationKey(address).length).toBeLessThanOrEqual(36);
  });
  it("konum gövdesinde boş eyalet göndermez, açık adres varsa ekler", () => {
    const emptyState = buildOwnLocation(ownAddressSchema("EBAY_DE").parse({ city: "Berlin", stateOrProvince: "", postalCode: "10115" }));
    expect(emptyState.location.address).not.toHaveProperty("stateOrProvince");
    const full = buildOwnLocation(ownAddressSchema("EBAY_US").parse({ addressLine1: "10 Main St", city: "Boston", stateOrProvince: "MA", postalCode: "02110" }));
    expect(full.location.address).toMatchObject({ addressLine1: "10 Main St", stateOrProvince: "MA" });
  });
});
