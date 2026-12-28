import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ generateText: vi.fn() }));
vi.mock("@/lib/ai/text-llm", () => ({ generateText: mocks.generateText }));

import {
  buildImagePlanPrompt,
  buildInfoPrompt,
  generateImagePlan,
  isTrueText,
  parseImagePlan,
  planSource,
  sceneTexts,
} from "@/lib/ebay/image-plan";

const details = {
  brand: "Winb",
  bullets: ["The timer ranges from 0-120 minutes and automatically shuts off.", "Dries your footwear within 1-2 hours."],
  specs: { Color: "White", "Package Dimensions": "11.38 x 7.44 inches", "Item model number": "SD-9" },
  images: [],
};
const source = planSource("Winb Shoe Dryer", details);
const ok = (text: string, fact: string, max = 34) => isTrueText({ text, fact }, max, source, "Winb");
const scene = (headline: string, fact = "automatically shuts off", over = {}) => ({
  headline: { text: headline, fact }, subline: null, badges: [], scene: "Product on a hallway floor.", ...over,
});
const answer = (...scenes: object[]) => JSON.stringify({ accent: "teal", scenes });

describe("görsel planı", () => {
  beforeEach(() => {
    mocks.generateText.mockReset();
  });

  it("paket ölçüsü ve model numarası kaynağa girmez", () => {
    expect(source).toContain("Color: White");
    expect(source).not.toMatch(/11\.38|SD-9/);
    expect(buildImagePlanPrompt({ title: "Winb Shoe Dryer", details, language: "de" })).toMatch(/German/);
  });

  it("yalnız bilgiyle kanıtlanan yazı geçer", () => {
    expect(ok("0-120 Minute Timer", "timer ranges from 0–120  minutes")).toBe(true);
    expect(ok("Dry in 10 Minutes", "Dries your footwear within 1-2 hours")).toBe(false); // sayı yok
    expect(ok("Waterproof Body", "fully waterproof body")).toBe(false); // alıntı yok
    expect(ok("Auto Shut-Off", "")).toBe(false);
    expect(ok("x".repeat(40), "automatically shuts off")).toBe(false);
  });

  it("marka, pazar yeri, üstünlük, garanti ve emoji geçmez", () => {
    const fact = "automatically shuts off";
    for (const t of ["Winb Auto Off", "Amazon Choice", "Best Auto Off", "#1 Dryer", "1-2 Year Warranty", "Auto Off 🔥"]) {
      expect(ok(t, fact)).toBe(false);
    }
  });

  it("kötü rozet ve alt başlık atılır, kötü başlık sahneyi düşürür, tekrar başlık alınmaz", () => {
    const plan = parseImagePlan(
      answer(
        scene("Set and Relax", undefined, {
          subline: { text: "Runs 99 hours", fact: "automatically shuts off" },
          badges: [{ text: "Auto Shut-Off", fact: "automatically shuts off" }, { text: "Steel", fact: "steel body" }],
        }),
        scene("Set and relax"),
        scene("Made of Gold", "solid gold")
      ),
      source,
      "Winb"
    );
    expect(plan.accent).toBe("teal");
    expect(plan.scenes).toHaveLength(1);
    expect(sceneTexts(plan.scenes[0])).toEqual(["Set and Relax", "Auto Shut-Off"]);
  });

  it("görsel prompt'u yazıları tırnakta verir, ürünü korur, sınırı aşmaz", () => {
    const p = buildInfoPrompt({ headline: "Auto Off", subline: "Stops by itself", badges: ["Timer"], scene: "s".repeat(500) }, "teal", "n".repeat(200));
    for (const t of ['"Auto Off"', '"Stops by itself"', '"Timer"', "IDENTICAL", "teal"]) expect(p).toContain(t);
    expect(p.length).toBeLessThan(4000);
  });

  it("az sahne çıkarsa bir kez daha dener, fazla olanı alır; hiç yanıt yoksa fırlatır", async () => {
    mocks.generateText.mockResolvedValueOnce(answer(scene("One"))).mockResolvedValueOnce(answer(scene("One"), scene("Two")));
    expect((await generateImagePlan({ title: "Winb Shoe Dryer", details, language: "en" })).scenes).toHaveLength(2);
    expect(mocks.generateText).toHaveBeenCalledTimes(2);
    mocks.generateText.mockReset();
    mocks.generateText.mockImplementation(async () => { throw new Error("kota"); });
    await expect(generateImagePlan({ title: "x", details, language: "en" })).rejects.toThrow(/kota/);
  });
});
