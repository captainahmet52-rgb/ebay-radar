import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { telegramChatId: "555111" as string | null, creditBalanceUsd: 0.5, lowBalanceNotifiedAt: null as Date | null },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: async () => ({ telegramChatId: db.user.telegramChatId, creditBalanceUsd: db.user.creditBalanceUsd }),
      // 6 saatlik atomik claim: koşulu sağlayan tek çağrı sayacı ilerletir
      updateMany: async ({ data }: { data: { lowBalanceNotifiedAt: Date } }) => {
        const last = db.user.lowBalanceNotifiedAt;
        if (last && data.lowBalanceNotifiedAt.getTime() - last.getTime() < 6 * 3600_000) return { count: 0 };
        db.user.lowBalanceNotifiedAt = data.lowBalanceNotifiedAt;
        return { count: 1 };
      },
    },
  },
}));

import { LOW_BALANCE_NOTICE_GAP_MS, lowBalanceText, notifyCustomerLowBalance } from "@/lib/customer-notify";

const fetchMock = vi.fn();

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = "CUSTTOKEN";
  process.env.TELEGRAM_OPS_BOT_TOKEN = "OPSTOKEN";
  db.user = { telegramChatId: "555111", creditBalanceUsd: 0.5, lowBalanceNotifiedAt: null };
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("notifyCustomerLowBalance", () => {
  it("müşteri botu anahtarıyla, doğru metinle gider", async () => {
    expect(await notifyCustomerLowBalance("u1", "takip kodu oluşturma", 0.43)).toBe(true);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/botCUSTTOKEN/");
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("OPSTOKEN");
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.chat_id).toBe("555111");
    expect(body.text).toContain("⚠️ Cüzdan bakiyen yetersiz — takip kodu oluşturma yapılamadı.");
    expect(body.text).toContain("Bakiye: $0.50.");
    expect(body.text).toContain("Gereken: $0.43.");
    expect(body.text).toMatch(/Panelden bakiye yükle: https?:\/\/\S+\/dashboard\/wallet$/);
  });

  it("gereken tutar bilinmiyorsa o cümle yazılmaz", () => {
    expect(lowBalanceText("sipariş", 1)).not.toContain("Gereken");
  });

  it("6 saat içinde ikinci mesaj gitmez, sonrasında yine gider", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    expect(await notifyCustomerLowBalance("u1", "a")).toBe(true);
    vi.setSystemTime(new Date("2026-12-15T15:59:00Z"));
    expect(await notifyCustomerLowBalance("u1", "a")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(new Date("2026-12-15T10:00:00Z").getTime() + LOW_BALANCE_NOTICE_GAP_MS + 1000));
    expect(await notifyCustomerLowBalance("u1", "a")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Telegram bağlı değilse gitmez ve susturma başlamaz", async () => {
    db.user.telegramChatId = null;
    expect(await notifyCustomerLowBalance("u1", "a")).toBe(false);
    expect(db.user.lowBalanceNotifiedAt).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("bot kurulu değilse sessizce geçer", async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(await notifyCustomerLowBalance("u1", "a")).toBe(false);
  });
});
