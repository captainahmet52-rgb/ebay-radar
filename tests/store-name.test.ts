import { describe, expect, it } from "vitest";
import { storeName } from "@/lib/store-name";

describe("mağaza adı", () => {
  it("eBay mağaza adı varsa onu kullanır", () => {
    expect(storeName({ ebayUserId: "i-abc", ebayUsername: "brightness_home" })).toBe("brightness_home");
  });

  it("ad null veya boşsa eBay iç koduna döner", () => {
    expect(storeName({ ebayUserId: "i-abc", ebayUsername: null })).toBe("i-abc");
    expect(storeName({ ebayUserId: "i-abc", ebayUsername: "" })).toBe("i-abc");
  });
});
