import { describe, expect, it } from "vitest";
import { parseSkin, SKIN_SCRIPT, skinTheme } from "@/components/layout/skin";

describe("panel tasarımları", () => {
  it("geçerli kayıtlı tasarımı önceliklendirir", () => {
    expect(parseSkin("deniz", null)).toBe("deniz");
    expect(parseSkin("renkli", "dark")).toBe("renkli");
    expect(parseSkin("vitrin", "dark")).toBe("vitrin");
  });

  it("eski karanlık ayarı denize, diğerlerini renklilere taşır", () => {
    expect(parseSkin(null, "dark")).toBe("deniz");
    expect(parseSkin(null, "light")).toBe("renkli");
    expect(parseSkin("gecersiz", null)).toBe("renkli");
    expect(parseSkin(null, null)).toBe("renkli");
  });

  it("tasarımın tema karşılığını verir", () => {
    expect(skinTheme("deniz")).toBe("dark");
    expect(skinTheme("renkli")).toBe("light");
    expect(skinTheme("vitrin")).toBe("light");
  });

  it("ilk boya betiği parseSkin ile aynı seçimi yapar", () => {
    for (const [saved, legacy] of [["deniz", "light"], ["renkli", "dark"], ["vitrin", null], [null, "dark"], [null, "light"], ["bad", null]] as const) {
      const attrs: Record<string, string> = {};
      const document = { documentElement: { setAttribute: (key: string, value: string) => { attrs[key] = value; } } };
      const localStorage = { getItem: (key: string) => key === "lean-skin" ? saved : legacy };
      new Function("localStorage", "document", SKIN_SCRIPT)(localStorage, document);
      const expected = parseSkin(saved, legacy);
      expect(attrs["data-tasarim"]).toBe(expected);
      expect(attrs["data-theme"]).toBe(skinTheme(expected));
    }
  });
});
