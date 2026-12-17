import { describe, expect, it } from "vitest";
import { etsyIdeaKey } from "@/lib/etsy/produce-product";

describe("Etsy fikir hafızası", () => {
  it("normalizes spacing and casing into the same global key", () => {
    expect(etsyIdeaKey("3D", "Kalemlik", "Botanical Desk Holder")).toBe(
      etsyIdeaKey("3d", " kalemlik ", " botanical   desk holder "),
    );
  });

  it("keeps different product concepts separate", () => {
    expect(etsyIdeaKey("3D", "Kalemlik", "Wave Desk Holder")).not.toBe(
      etsyIdeaKey("3D", "Kalemlik", "Leaf Desk Holder"),
    );
  });
});
