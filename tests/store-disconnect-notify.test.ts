import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), telegram: vi.fn(), admin: vi.fn(), owner: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { ebayAccount: { findMany: mocks.findMany } } }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: mocks.telegram }));
vi.mock("@/lib/admin-notify", () => ({ notifyEbayStoreDisconnected: mocks.admin }));
vi.mock("@/lib/ops/notify", () => ({ notifyOwner: mocks.owner }));

import { notifyStoreDisconnected, remindDisconnectedStores } from "@/lib/store-disconnect-notify";

const store = { id: "a1", userId: "u1", ebayUserId: "shop1" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.telegram.mockResolvedValue(true);
});

describe("notifyStoreDisconnected", () => {
  test("müşteriye ulaşırsa sahibe ek uyarı gitmez", async () => {
    await notifyStoreDisconnected(store);
    expect(mocks.telegram).toHaveBeenCalledWith("u1", expect.stringContaining("shop1"));
    expect(mocks.owner).not.toHaveBeenCalled();
    expect(mocks.admin).toHaveBeenCalledWith("u1", "shop1");
  });

  test.each([
    ["ulaşmazsa", () => mocks.telegram.mockResolvedValue(false)],
    ["hata verirse", () => mocks.telegram.mockRejectedValue(new Error("down"))],
  ])("Telegram %s sahibe haber verir, admin bildirimi yine gider", async (_ad, arrange) => {
    arrange();
    await notifyStoreDisconnected(store);
    expect(mocks.owner).toHaveBeenCalledWith("urgent", expect.stringContaining("ulaşmadı"));
    expect(mocks.admin).toHaveBeenCalledTimes(1);
  });
});

describe("remindDisconnectedStores", () => {
  test("yalnız aktif, kopuk ve 12 saat ile 7 gün arası mağazaları arar", async () => {
    mocks.findMany.mockResolvedValue([]);
    await remindDisconnectedStores(new Date("2026-12-27T07:00:00Z"));
    expect(mocks.findMany.mock.calls[0][0].where).toEqual({
      isActive: true,
      needsReauth: true,
      reauthSince: { gte: new Date("2026-12-20T07:00:00Z"), lte: new Date("2026-12-26T19:00:00Z") },
    });
  });

  test("biri ulaşmazsa diğerine yine yazar ve ulaşanı sayar", async () => {
    mocks.findMany.mockResolvedValue([store, { id: "a2", userId: "u2", ebayUserId: "shop2" }]);
    mocks.telegram.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await remindDisconnectedStores()).toEqual({ total: 2, sent: 1 });
    expect(mocks.owner).toHaveBeenCalledTimes(1);
  });
});
