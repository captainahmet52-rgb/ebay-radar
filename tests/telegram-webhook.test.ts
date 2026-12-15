import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendTelegram: vi.fn(),
  consume: vi.fn(),
}));

vi.mock("@/lib/telegram", async () => {
  const actual = await vi.importActual<typeof import("@/lib/telegram")>("@/lib/telegram");
  return { ...actual, sendTelegram: mocks.sendTelegram };
});
vi.mock("@/lib/telegram-link", async () => {
  const actual = await vi.importActual<typeof import("@/lib/telegram-link")>("@/lib/telegram-link");
  return { ...actual, consumeLinkToken: mocks.consume };
});
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { POST as customerPost } from "@/app/api/telegram/webhook/route";
import { POST as opsPost } from "@/app/api/telegram/ops-webhook/route";
import { EXPIRED_TEXT } from "@/lib/telegram-webhook";

const TOKEN = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";

function call(post: typeof customerPost, secret: string | null, text: string, chatType = "private") {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret) headers["x-telegram-bot-api-secret-token"] = secret;
  const req = new Request("http://localhost/api/telegram/webhook", {
    method: "POST",
    headers,
    body: JSON.stringify({ message: { chat: { id: 424242, type: chatType }, text } }),
  });
  return post(req as never);
}

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = "cust-token";
  process.env.TELEGRAM_WEBHOOK_SECRET = "cust-secret";
  process.env.TELEGRAM_OPS_BOT_TOKEN = "ops-token";
  process.env.TELEGRAM_OPS_WEBHOOK_SECRET = "ops-secret";
  mocks.sendTelegram.mockReset();
  mocks.sendTelegram.mockResolvedValue(true);
  mocks.consume.mockReset();
});

describe("müşteri botu webhook'u", () => {
  it("yanlış ya da eksik secret 401 döner", async () => {
    expect((await call(customerPost, "yanlis", "/start")).status).toBe(401);
    expect((await call(customerPost, null, "/start")).status).toBe(401);
    expect((await call(customerPost, "ops-secret", "/start")).status).toBe(401);
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
  });

  it("/start <geçerli jeton> hesabı bağlar ve 'Bağlandın' yanıtlar (müşteri listesi, müşteri botu)", async () => {
    mocks.consume.mockResolvedValue({ id: "u1", role: "user", isAffiliate: false });
    const res = await call(customerPost, "cust-secret", `/start ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(mocks.consume).toHaveBeenCalledWith(TOKEN, "424242", "customer");
    const [chat, text, bot] = mocks.sendTelegram.mock.calls[0];
    expect(chat).toBe("424242");
    expect(bot).toBe("customer");
    expect(text).toContain("Bağlandın ✅");
    expect(text).toContain("Mağaza bağlantısı koptu");
    expect(text).not.toContain("CAPTCHA");
  });

  it("/start <süresi dolmuş jeton> süre doldu mesajı verir", async () => {
    mocks.consume.mockResolvedValue(null);
    await call(customerPost, "cust-secret", `/start ${TOKEN}`);
    expect(mocks.sendTelegram.mock.calls[0][1]).toBe(EXPIRED_TEXT);
    expect(EXPIRED_TEXT).toContain("Telegram'ı bağla");
  });

  it("bozuk biçimli jeton tüketilmeden süre doldu der", async () => {
    await call(customerPost, "cust-secret", "/start bozuk!");
    expect(mocks.consume).not.toHaveBeenCalled();
    expect(mocks.sendTelegram.mock.calls[0][1]).toBe(EXPIRED_TEXT);
  });

  it("düz /start ve /id talimat verir, sohbet ID'sini de gösterir", async () => {
    await call(customerPost, "cust-secret", "/start");
    await call(customerPost, "cust-secret", "/id");
    for (const c of mocks.sendTelegram.mock.calls) {
      expect(c[1]).toContain("'Telegram'ı bağla' butonuna bas");
      expect(c[1]).toContain("424242");
    }
    expect(mocks.consume).not.toHaveBeenCalled();
  });

  it("özel olmayan sohbet (grup) yok sayılır", async () => {
    const res = await call(customerPost, "cust-secret", `/start ${TOKEN}`, "group");
    expect(res.status).toBe(200);
    expect(mocks.consume).not.toHaveBeenCalled();
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
  });
});

describe("ekip botu webhook'u", () => {
  it("ops secret kontrolü: müşteri secret'ı ile 401", async () => {
    expect((await call(opsPost, "cust-secret", "/start")).status).toBe(401);
    expect((await call(opsPost, "yanlis", "/start")).status).toBe(401);
    expect((await call(opsPost, null, "/start")).status).toBe(401);
  });

  it("secret env'i yoksa her istek reddedilir", async () => {
    delete process.env.TELEGRAM_OPS_WEBHOOK_SECRET;
    expect((await call(opsPost, "ops-secret", "/start")).status).toBe(401);
  });

  it("jetonu 'ops' botu için tüketir, ekip listesiyle ve ekip botundan yanıtlar", async () => {
    mocks.consume.mockResolvedValue({ id: "k1", role: "operator", isAffiliate: false });
    await call(opsPost, "ops-secret", `/start ${TOKEN}`);
    expect(mocks.consume).toHaveBeenCalledWith(TOKEN, "424242", "ops");
    const [, text, bot] = mocks.sendTelegram.mock.calls[0];
    expect(bot).toBe("ops");
    expect(text).toContain("Bağlandın ✅");
    expect(text).toContain("Takılan sipariş");
    expect(text).toContain("CAPTCHA");
    expect(text).toContain("Kapanan bot");
  });

  it("partner için partner listesi gelir", async () => {
    mocks.consume.mockResolvedValue({ id: "p1", role: "user", isAffiliate: true });
    await call(opsPost, "ops-secret", `/start ${TOKEN}`);
    const text = mocks.sendTelegram.mock.calls[0][1] as string;
    expect(text).toContain("komisyon");
    expect(text).not.toContain("Takılan sipariş");
  });

  it("admin için sitede ters giden her şey satırı da gelir", async () => {
    mocks.consume.mockResolvedValue({ id: "a1", role: "admin", isAffiliate: false });
    await call(opsPost, "ops-secret", `/start ${TOKEN}`);
    expect(mocks.sendTelegram.mock.calls[0][1]).toContain("Sitede ters giden");
  });
});
