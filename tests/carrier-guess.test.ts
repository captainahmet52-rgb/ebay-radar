import { describe, expect, it } from "vitest";
import { guessCarrierFromNumber } from "@/lib/carriers";

describe("guessCarrierFromNumber", () => {
  it("recognises Amazon Logistics TBA numbers", () => {
    expect(guessCarrierFromNumber("TBA312345678901")?.key).toBe("amazon");
  });

  it("recognises UPS 1Z numbers regardless of case and spaces", () => {
    expect(guessCarrierFromNumber("1z 999 aa1 01 2345 6784")?.key).toBe("ups");
  });

  it("recognises USPS 22-digit numbers", () => {
    expect(guessCarrierFromNumber("9400111899223197428490")?.key).toBe("usps");
  });

  it("recognises 12-digit FedEx numbers", () => {
    expect(guessCarrierFromNumber("123456789012")?.key).toBe("fedex");
  });

  it("returns null when the format is unknown instead of forcing a carrier", () => {
    expect(guessCarrierFromNumber("ABC123")).toBeNull();
    expect(guessCarrierFromNumber("")).toBeNull();
  });
});
