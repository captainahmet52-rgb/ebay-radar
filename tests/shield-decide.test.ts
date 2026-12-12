import { describe, expect, it } from "vitest";
import { decideShield, shieldMessage } from "@/lib/listing-health/shield";

describe("decideShield", () => {
  it("Below Standard → paused", () => {
    const d = decideShield("BELOW_STANDARD", {});
    expect(d.mode).toBe("paused");
    expect(d.reason).toContain("Below Standard");
  });

  it("hata oranı %2'yi aşarsa (yeterli vaka) paused", () => {
    const d = decideShield("ABOVE_STANDARD", { defectRatePct: 2.4, defectCount: 12 });
    expect(d.mode).toBe("paused");
    expect(d.reason).toContain("İşlem hata oranı");
  });

  it("oran aşıyor ama vaka sayısı eBay'in serbest eşiğinde → paused DEĞİL, careful", () => {
    const d = decideShield("ABOVE_STANDARD", { defectRatePct: 3, defectCount: 2 });
    expect(d.mode).toBe("careful");
  });

  it("çözümsüz vaka oranı %0,3 üstü ve 2'den fazla vaka → paused", () => {
    expect(decideShield("ABOVE_STANDARD", { casesRatePct: 0.5, casesCount: 3 }).mode).toBe("paused");
    expect(decideShield("ABOVE_STANDARD", { casesRatePct: 0.5, casesCount: 2 }).mode).toBe("careful");
  });

  it("geç kargo >%7 → paused (Kalkan'ın kendi sınırı)", () => {
    expect(decideShield("ABOVE_STANDARD", { lateShipmentRatePct: 8 }).mode).toBe("paused");
  });

  it("sınırın %75'ine yaklaşınca careful", () => {
    const d = decideShield("TOP_RATED", { defectRatePct: 1.5 });
    expect(d.mode).toBe("careful");
    expect(d.reason).toContain("yarıya");
  });

  it("%75'in hemen altı normal", () => {
    expect(decideShield("TOP_RATED", { defectRatePct: 1.49 }).mode).toBe("normal");
  });

  it("takip yükleme oranı düşükse careful (asla paused değil)", () => {
    expect(decideShield("ABOVE_STANDARD", { trackingRatePct: 80 }).mode).toBe("careful");
    expect(decideShield("ABOVE_STANDARD", { trackingRatePct: 95 }).mode).toBe("normal");
  });

  it("açık vaka sayısı 3 ve üstü careful", () => {
    expect(decideShield("ABOVE_STANDARD", { defectRatePct: 0.1 }, 3).mode).toBe("careful");
    expect(decideShield("ABOVE_STANDARD", { defectRatePct: 0.1 }, 2).mode).toBe("normal");
  });

  it("paused careful'ı ezer", () => {
    const d = decideShield("ABOVE_STANDARD", { defectRatePct: 5, defectCount: 20, lateShipmentRatePct: 6 }, 5);
    expect(d.mode).toBe("paused");
  });

  it("veri yoksa normal ve bunu söyler", () => {
    const d = decideShield(null, {});
    expect(d.mode).toBe("normal");
    expect(d.reason).toContain("verisi yok");
  });

  it("null metrikler sınır sayılmaz", () => {
    expect(decideShield("TOP_RATED", { defectRatePct: null, casesRatePct: null }).mode).toBe("normal");
  });
});

describe("shieldMessage", () => {
  it("mod değişimini mağaza adıyla anlatır", () => {
    const msg = shieldMessage("mystore", "normal", { mode: "paused", reason: "Sınır aşıldı" });
    expect(msg).toContain("mystore");
    expect(msg).toContain("normal → paused");
    expect(msg).toContain("DURDURULDU");
  });
});
