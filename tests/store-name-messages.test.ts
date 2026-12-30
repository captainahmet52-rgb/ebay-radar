import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  notifyUserTelegram: vi.fn(),
  notifyEbayStoreDisconnected: vi.fn(),
  notifyOwner: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findMany: mocks.findMany } } }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: mocks.notifyUserTelegram }));
vi.mock("@/lib/admin-notify", () => ({ notifyEbayStoreDisconnected: mocks.notifyEbayStoreDisconnected }));
vi.mock("@/lib/ops/notify", () => ({ notifyOwner: mocks.notifyOwner }));

import { notifyStoreDisconnected } from "@/lib/store-disconnect-notify";

describe("mağaza adı bildirimleri", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.notifyUserTelegram.mockResolvedValue(true);
  });

  it("bildirimlerde bilinen mağaza adını kullanır", async () => {
    await notifyStoreDisconnected({ id: "e", userId: "u", ebayUserId: "i-abc", ebayUsername: "brightness_home" });

    const text = mocks.notifyUserTelegram.mock.calls[0][1] as string;
    expect(text).toContain("brightness_home");
    expect(text).not.toContain("i-abc");
    expect(mocks.notifyEbayStoreDisconnected).toHaveBeenCalledWith("u", "brightness_home");
  });

  it("mağaza adı yoksa eBay iç kodunu kullanır", async () => {
    await notifyStoreDisconnected({ id: "e", userId: "u", ebayUserId: "i-abc", ebayUsername: null });

    expect(mocks.notifyUserTelegram.mock.calls[0][1]).toContain("i-abc");
  });
});
