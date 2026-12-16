import { describe, expect, it } from "vitest";
import {
  ETSY_TAG_COUNT,
  ETSY_TITLE_MAX,
  MAX_SCENE_ATTEMPTS,
  SCENE_TIMEOUT_MS,
  buildEtsyCopyPrompt,
  buildScenePrompt,
  initialScenes,
  normalizeTag,
  normalizeTags,
  parseEtsyCopy,
  readScenes,
  sceneNeedsSubmit,
  sniffImageMime,
  summarizeScenes,
  type SceneJob,
} from "@/lib/etsy/photo-core";

const thirteen = [
  "knit beanie", "wool hat", "winter hat", "handmade gift", "cozy beanie", "chunky knit hat", "gift for her",
  "warm hat", "slouchy beanie", "christmas gift", "ski hat", "cable knit", "women beanie",
];

function reply(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    title: "Chunky Knit Beanie, Warm Wool Winter Hat for Women, Cozy Slouchy Gift",
    description:
      "Stay warm all winter with this chunky knit beanie.\n• Soft and thick knit\n• Slouchy relaxed fit\nA lovely gift for someone special.",
    tags: thirteen,
    ...over,
  });
}

describe("sniffImageMime", () => {
  it("recognizes real image bytes, not file names", () => {
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    const webp = new TextEncoder().encode("RIFF0000WEBPVP8 ");
    expect(sniffImageMime(webp)).toBe("image/webp");
    expect(sniffImageMime(new TextEncoder().encode("<svg></svg>"))).toBeNull();
  });
});

describe("Etsy tags", () => {
  it("keeps only Etsy-safe characters and max 20 letters", () => {
    expect(normalizeTag("  Gift for HER! ")).toBe("gift for her");
    expect(normalizeTag("this tag is way too long for etsy")).toBeNull();
    expect(normalizeTag("x")).toBeNull();
  });

  it("dedupes and stops at 13", () => {
    const tags = normalizeTags([...thirteen, "Knit Beanie", "extra one"]);
    expect(tags).toHaveLength(ETSY_TAG_COUNT);
    expect(new Set(tags).size).toBe(ETSY_TAG_COUNT);
  });
});

describe("parseEtsyCopy", () => {
  it("accepts a valid listing", () => {
    const copy = parseEtsyCopy(`Here you go:\n${reply()}`);
    expect(copy.tags).toHaveLength(13);
    expect(copy.title.length).toBeLessThanOrEqual(ETSY_TITLE_MAX);
  });

  it("rejects fewer than 13 usable tags so the AI is asked again", () => {
    expect(() => parseEtsyCopy(reply({ tags: thirteen.slice(0, 10) }))).toThrow(/13/);
  });

  it("cuts long titles at a word and strips forbidden characters", () => {
    const long = `Cozy $Beanie$ ${"warm knit hat ".repeat(20)}`;
    const copy = parseEtsyCopy(reply({ title: long }));
    expect(copy.title.length).toBeLessThanOrEqual(ETSY_TITLE_MAX);
    expect(copy.title).not.toContain("$");
    expect(copy.title.endsWith(" ")).toBe(false);
  });

  it("removes HTML from the description", () => {
    const copy = parseEtsyCopy(reply({ description: `<b>Bold</b> ${"nice soft knit hat. ".repeat(6)}` }));
    expect(copy.description).not.toMatch(/<b>/);
  });

  it("refuses risky shipping promises", () => {
    const desc = `Fast shipping guaranteed! ${"nice soft knit hat. ".repeat(6)}`;
    expect(() => parseEtsyCopy(reply({ description: desc }))).toThrow(/Riskli/);
  });
});

describe("prompts", () => {
  it("copy prompt forbids invented claims and includes the note", () => {
    const p = buildEtsyCopyPrompt("hand knitted wool");
    expect(p).toContain("hand knitted wool");
    expect(p).toMatch(/do not claim handmade/i);
  });

  it("scene prompts keep the product identical and differ by setting", () => {
    const prompts = Array.from({ length: 9 }, (_, i) => buildScenePrompt(i, "Knit beanie"));
    for (const p of prompts) expect(p).toMatch(/IDENTICAL/);
    expect(new Set(prompts).size).toBe(9);
  });
});

describe("scene jobs", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  const started = new Date(now.getTime() - 10 * 60 * 1000);
  const done = (scene: number): SceneJob => ({
    scene, jobId: `j${scene}`, status: "done", imageUrl: `https://img/${scene}.png`, attempts: 1, error: null,
  });

  it("needs all four standard scenes before the product is ready", () => {
    const jobs = [done(0), done(1), done(2), { ...done(3), status: "processing" as const, imageUrl: null }];
    expect(summarizeScenes(jobs, started, now)).toEqual({ state: "pending" });
    expect(summarizeScenes([done(0), done(1), done(2), done(3)], started, now)).toEqual({
      state: "ready",
      urls: ["https://img/0.png", "https://img/1.png", "https://img/2.png", "https://img/3.png"],
    });
  });

  it("keeps the nine-scene add-on when resuming a stored job", () => {
    const jobs = initialScenes(9);
    expect(readScenes(jobs)).toHaveLength(9);
    expect(summarizeScenes(jobs.slice(0, 8).map((job) => done(job.scene)).concat(jobs[8]), started, now).state).toBe("pending");
    expect(summarizeScenes(jobs.map((job) => done(job.scene)), started, now).state).toBe("ready");
  });

  it("retries a failed scene once, then gives up", () => {
    const failedOnce: SceneJob = { ...done(1), status: "failed", imageUrl: null, attempts: 1, error: "bad" };
    expect(sceneNeedsSubmit(failedOnce)).toBe(true);
    const exhausted = { ...failedOnce, attempts: MAX_SCENE_ATTEMPTS };
    expect(sceneNeedsSubmit(exhausted)).toBe(false);
    expect(summarizeScenes([done(0), exhausted, done(2)], started, now)).toEqual({ state: "failed", reason: "bad" });
  });

  it("gives up after the timeout", () => {
    const old = new Date(now.getTime() - SCENE_TIMEOUT_MS - 1000);
    const jobs = initialScenes().map((j) => ({ ...j, status: "processing" as const, jobId: "x", attempts: 1 }));
    expect(summarizeScenes(jobs, old, now).state).toBe("failed");
  });

  it("reads stored JSON safely", () => {
    const jobs = readScenes([{ scene: 1, status: "bogus", attempts: "x" }, null, "junk"]);
    expect(jobs).toHaveLength(3);
    expect(jobs[1]).toMatchObject({ scene: 1, status: "new", attempts: 0 });
    expect(readScenes(null)).toEqual(initialScenes());
  });
});
