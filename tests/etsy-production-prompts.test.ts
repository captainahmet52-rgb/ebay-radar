import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createJob: vi.fn(), saveImage: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/sharkapi", () => ({
  createJob: mocks.createJob, findJobByClientRef: vi.fn().mockResolvedValue(null),
  getJob: vi.fn(), isSharkApiConfigured: () => true, PROMPT_MAX: 4000,
}));
vi.mock("@/lib/etsy/media", () => ({ saveEtsyImage: mocks.saveImage }));
vi.mock("@/lib/etsy/fallback-copy", () => ({ fallbackEtsyConcept: () => ({
  subject: "product", details: "realistic product", copy: {
    title: "Handmade item for display", description: "A handmade product shown in clear photographs from several angles, with its visible details and intended display context described in plain language.",
    tags: Array.from({ length: 13 }, (_, index) => `tag${index + 1}`),
  },
}) }));

import { generateEtsyDraft } from "@/lib/etsy/produce-product";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const prompts = Array.from({ length: 10 }, (_, index) => `Unique photo direction number ${index + 1}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("api.openai.com")) throw new Error("Text service unavailable");
    return new Response(png, { status: 200, headers: { "Content-Type": "image/png" } });
  }));
  mocks.createJob.mockImplementation(async (input) => ({
    id: input.clientRef, status: "done", image_url: `https://shark.example/${input.clientRef}.png`,
  }));
  let next = 0;
  mocks.saveImage.mockImplementation(async () => `https://leanautomation.pro/api/etsy/media/image-${++next}.png`);
});

describe("Etsy image prompt production", () => {
  it("sends the seller's five directions for Crochet and edits the first product image", async () => {
    const result = await generateEtsyDraft({
      category: "Crochet", subCategory: "Amigurumi", runId: "crochet-1", imageCount: 5, imagePrompts: prompts.slice(0, 5),
    });
    expect(result.images).toHaveLength(5);
    expect(mocks.createJob).toHaveBeenCalledTimes(5);
    mocks.createJob.mock.calls.forEach(([input], index) => {
      expect(input.prompt).toContain(prompts[index]);
      if (index > 0) expect(input.imageUrl).toContain("leanautomation.pro/api/etsy/media/image-1.png");
    });
  });

  it("uses the approved 3D reference once, then chains every scene from the first generated image", async () => {
    const reference = "https://leanautomation.pro/api/etsy/media/reference.png";
    const result = await generateEtsyDraft({
      category: "3D", subCategory: "Kalemlik", runId: "3d-1", referenceImage: reference,
      imageCount: 10, imagePrompts: prompts,
    });
    expect(result.images).toHaveLength(10);
    expect(mocks.createJob).toHaveBeenCalledTimes(10);
    expect(mocks.createJob.mock.calls[0][0].prompt).toContain("realistic product");
    expect(mocks.createJob.mock.calls[0][0].prompt).toContain("original idea variation");
    expect(mocks.createJob.mock.calls[0][0].prompt).toContain("Ignore conflicting direction to copy decorative design");
    mocks.createJob.mock.calls.forEach(([input], index) => {
      expect(input.prompt).toContain(prompts[index]);
      expect(input.prompt).toContain("EXACT");
      if (index === 0) expect(input.imageUrl).toBe(reference);
      else expect(input.imageUrl).toContain("leanautomation.pro/api/etsy/media/image-1.png");
    });
  });
});
