import { describe, test, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  userFindMany: vi.fn(),
  sendTelegram: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    partnerReminder: { findMany: mocks.findMany, updateMany: mocks.updateMany },
    user: { findMany: mocks.userFindMany },
  },
}));
vi.mock("@/lib/telegram", () => ({ sendTelegram: mocks.sendTelegram, isTelegramConfigured: () => true }));

import { runDueReminders } from "@/lib/partner/reminders";
import { istanbulInstant, dayKeyToIndex } from "@/lib/partner/reminders-core";

const tr = (day: string, hm: string) => istanbulInstant(dayKeyToIndex(day) as number, hm);
const NOW = tr("2026-12-14", "10:05");

function row(over: Record<string, unknown> = {}) {
  return {
    id: "r1",
    userId: "u1",
    title: "Ali'yi ara",
    message: null,
    leadId: null,
    repeat: "daily",
    weekdays: [],
    everyNDays: null,
    timeHm: "10:00",
    nextRunAt: tr("2026-12-14", "10:00"),
    lastSentAt: null,
    active: true,
    createdAt: tr("2026-12-01", "10:00"),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.sendTelegram.mockResolvedValue(true);
  mocks.userFindMany.mockResolvedValue([{ id: "u1", telegramChatId: "12345", partnerNotifyPrefs: null }]);
});

describe("runDueReminders", () => {
  test("vakti gelen hatırlatma gönderilir ve bir sonraki güne ilerler", async () => {
    mocks.findMany.mockResolvedValueOnce([row()]);
    const res = await runDueReminders(NOW);
    expect(res).toEqual({ claimed: 1, sent: 1, skipped: 0 });
    expect(mocks.sendTelegram).toHaveBeenCalledWith("12345", "⏰ Ali'yi ara", "ops");
    const call = mocks.updateMany.mock.calls[0][0];
    expect(call.where).toMatchObject({ id: "r1", nextRunAt: tr("2026-12-14", "10:00"), active: true });
    expect(call.data.nextRunAt).toEqual(tr("2026-12-15", "10:00"));
  });

  test("tek seferlik gönderimden sonra pasife alınır", async () => {
    mocks.findMany.mockResolvedValueOnce([row({ repeat: "once" })]);
    await runDueReminders(NOW);
    expect(mocks.updateMany.mock.calls[0][0].data).toMatchObject({ active: false });
  });

  test("mesaj varsa başlığın altına eklenir", async () => {
    mocks.findMany.mockResolvedValueOnce([row({ message: "Fiyatı konuş" })]);
    await runDueReminders(NOW);
    expect(mocks.sendTelegram).toHaveBeenCalledWith("12345", "⏰ Ali'yi ara\nFiyatı konuş", "ops");
  });

  test("başka koşu aynı kaydı aldıysa (güncelleme 0 satır) ÇİFT GÖNDERİM olmaz", async () => {
    mocks.findMany.mockResolvedValueOnce([row()]);
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    const res = await runDueReminders(NOW);
    expect(res).toEqual({ claimed: 0, sent: 0, skipped: 0 });
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
  });

  test("hatırlatma bildirimi kapalıysa gönderilmez ama zamanlama ilerler", async () => {
    mocks.userFindMany.mockResolvedValue([{ id: "u1", telegramChatId: "12345", partnerNotifyPrefs: { reminder: false } }]);
    mocks.findMany.mockResolvedValueOnce([row()]);
    const res = await runDueReminders(NOW);
    expect(res).toEqual({ claimed: 1, sent: 0, skipped: 1 });
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
  });

  test("Telegram bağlı değilse gönderilmez", async () => {
    mocks.userFindMany.mockResolvedValue([{ id: "u1", telegramChatId: null, partnerNotifyPrefs: null }]);
    mocks.findMany.mockResolvedValueOnce([row()]);
    const res = await runDueReminders(NOW);
    expect(res.sent).toBe(0);
    expect(res.skipped).toBe(1);
  });

  test("vakti gelen yoksa hiçbir şey yapmaz", async () => {
    mocks.findMany.mockResolvedValueOnce([]);
    expect(await runDueReminders(NOW)).toEqual({ claimed: 0, sent: 0, skipped: 0 });
    expect(mocks.userFindMany).not.toHaveBeenCalled();
  });

  test("sorgu yalnız aktif ve vakti gelenleri, sınırlı sayıda alır", async () => {
    mocks.findMany.mockResolvedValueOnce([]);
    await runDueReminders(NOW);
    expect(mocks.findMany.mock.calls[0][0]).toMatchObject({ where: { active: true, nextRunAt: { lte: NOW } }, take: 200 });
  });
});
