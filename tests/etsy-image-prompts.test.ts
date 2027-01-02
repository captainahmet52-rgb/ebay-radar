import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), findFirst: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyStore: { findFirst: mocks.findFirst, update: mocks.update } } }));

import { PUT } from "@/app/api/etsy/stores/[id]/image-prompts/route";

const context = { params: Promise.resolve({ id: "store-1" }) };
const prompts = Array.from({ length: 10 }, (_, index) => `Photo direction for image ${index + 1}`);
const request = (items: string[]) => new NextRequest("http://localhost/api/etsy/stores/store-1/image-prompts", {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompts: items }),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "seller-1" } });
  mocks.findFirst.mockResolvedValue({ id: "store-1", category: "Crochet", extraImages: false });
  mocks.update.mockImplementation(async (args) => ({ imagePrompts: args.data.imagePrompts }));
});

describe("Etsy seller image prompts", () => {
  it("requires a signed-in seller", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await PUT(request(prompts.slice(0, 5)), context)).status).toBe(401);
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("validates all five directions before storing", async () => {
    expect((await PUT(request(prompts.slice(0, 4)), context)).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("does not modify another seller's store", async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect((await PUT(request(prompts.slice(0, 5)), context)).status).toBe(404);
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "store-1", userId: "seller-1" } }));
  });

  it("saves five prompts for Crochet and ten for the extra-image option", async () => {
    expect((await PUT(request(prompts.slice(0, 5)), context)).status).toBe(200);
    mocks.findFirst.mockResolvedValue({ id: "store-1", category: "3D", extraImages: true });
    expect((await PUT(request(prompts.slice(0, 5)), context)).status).toBe(409);
    expect((await PUT(request(prompts), context)).status).toBe(200);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { imagePrompts: prompts } }));
  });
});
