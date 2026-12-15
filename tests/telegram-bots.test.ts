import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mocks.userFindUnique, findMany: mocks.userFindMany } },
}));
vi.mock("@/lib/ops/settings", () => ({ getOps: vi.fn(async () => ({})), setOps: vi.fn(async () => {}) }));

import { notifyOpsTelegram, notifyUserTelegram, sendTelegram } from "@/lib/telegram";
import { notifyOperators, notifyOwner } from "@/lib/ops/notify";

const fetchMock = vi.fn();

function urls(): string[] {
  return fetchMock.mock.calls.map((c) => String(c[0]));
}

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = "CUSTTOKEN";
  process.env.TELEGRAM_OPS_BOT_TOKEN = "OPSTOKEN";
  process.env.ADMIN_EMAIL = "boss@example.com";
  process.env.TELEGRAM_OWNER_CHAT_ID = "9000001";
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  mocks.userFindUnique.mockReset();
  mocks.userFindMany.mockReset();
  mocks.userFindMany.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TELEGRAM_OWNER_CHAT_ID;
  delete process.env.ADMIN_EMAIL;
});

describe("iki bot", () => {
  it("varsayılan müşteri botu, 'ops' ekip botu anahtarını kullanır", async () => {
    await sendTelegram("123456", "a");
    await sendTelegram("123456", "b", "ops");
    expect(urls()[0]).toContain("/botCUSTTOKEN/");
    expect(urls()[1]).toContain("/botOPSTOKEN/");
  });

  it("ekip botu anahtarı yoksa gönderilmez (müşteri botuna düşmez)", async () => {
    delete process.env.TELEGRAM_OPS_BOT_TOKEN;
    expect(await sendTelegram("123456", "x", "ops")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("notifyOpsTelegram ekip botundan, notifyUserTelegram müşteri botundan gider", async () => {
    mocks.userFindUnique.mockResolvedValue({ telegramChatId: "555111" });
    await notifyOpsTelegram("u1", "ekip");
    await notifyUserTelegram("u1", "müşteri");
    expect(urls()[0]).toContain("/botOPSTOKEN/");
    expect(urls()[1]).toContain("/botCUSTTOKEN/");
  });

  it("notifyOwner ekip botundan gider: sahip sohbetlerine (env + ADMIN_EMAIL hesabı)", async () => {
    mocks.userFindMany.mockResolvedValue([{ telegramChatId: "9000002" }]);
    await notifyOwner("urgent", "test");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const u of urls()) expect(u).toContain("/botOPSTOKEN/");
    expect(urls().join()).not.toContain("CUSTTOKEN");
    const chats = fetchMock.mock.calls.map((c) => JSON.parse(String(c[1].body)).chat_id).sort();
    expect(chats).toEqual(["9000001", "9000002"]);
  });

  it("notifyOperators ekip botundan, yalnız operator sohbetlerine gider", async () => {
    mocks.userFindMany.mockResolvedValue([{ telegramChatId: "777111" }]);
    await notifyOperators("takılan sipariş");
    expect(urls()).toHaveLength(1);
    expect(urls()[0]).toContain("/botOPSTOKEN/");
  });

  it("notifyOwner hata durumunda fırlatmaz", async () => {
    mocks.userFindMany.mockRejectedValue(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(notifyOwner("info", "x")).resolves.toBeUndefined();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("OPSTOKEN");
    warn.mockRestore();
  });
});
