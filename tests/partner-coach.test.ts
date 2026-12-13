import { describe, test, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindMany: vi.fn(),
  reportFindMany: vi.fn(),
  reportCreate: vi.fn(),
  reportUpdateMany: vi.fn(),
  groupBy: vi.fn(),
  leadFindMany: vi.fn(),
  sendTelegram: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findMany: mocks.userFindMany },
    partnerCoachReport: { findMany: mocks.reportFindMany, create: mocks.reportCreate, updateMany: mocks.reportUpdateMany },
    salesCallLog: { groupBy: mocks.groupBy },
    salesLead: { findMany: mocks.leadFindMany },
  },
}));
vi.mock("@/lib/telegram", () => ({ sendTelegram: mocks.sendTelegram, isTelegramConfigured: () => true }));

import { generateCoachText, runCoachReports } from "@/lib/partner/coach";
import { isCoachWindow, safeName, summarizeLeads, templateCoachText, clampText, MAX_COACH_CHARS, type DayStats } from "@/lib/partner/coach-core";

// İstanbul = UTC+3
const at = (iso: string) => new Date(iso);
const STATS: DayStats = {
  day: "2026-12-14",
  calls: 4,
  outcomes: { no_answer: 2, appointment: 1, sold: 1 },
  sold: 1,
  appointmentsMade: 1,
  openLeads: 2,
  appointmentsToday: [],
  appointmentsTomorrow: [{ name: "Ayşe", timeHm: "11:00" }],
  stale: ["Mehmet"],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFindMany.mockResolvedValue([{ id: "p1", telegramChatId: "999", partnerNotifyPrefs: null }]);
  mocks.reportFindMany.mockResolvedValue([]);
  mocks.reportCreate.mockResolvedValue({ id: "rep1" });
  mocks.reportUpdateMany.mockResolvedValue({ count: 1 });
  mocks.groupBy.mockResolvedValue([{ outcome: "no_answer", _count: { _all: 2 } }]);
  mocks.leadFindMany.mockResolvedValue([]);
  mocks.sendTelegram.mockResolvedValue(true);
  delete process.env.ANTHROPIC_API_KEY;
});

describe("isCoachWindow", () => {
  test("19:59 hayır, 20:00 evet, 21:59 evet, 22:00 hayır", () => {
    expect(isCoachWindow(19)).toBe(false);
    expect(isCoachWindow(20)).toBe(true);
    expect(isCoachWindow(21)).toBe(true);
    expect(isCoachWindow(22)).toBe(false);
  });
});

describe("runCoachReports penceresi", () => {
  test("19:59 (İstanbul) → hiçbir şey yapmaz", async () => {
    const res = await runCoachReports(at("2026-12-14T16:59:00Z"));
    expect(res).toEqual({ created: 0, sent: 0, skipped: 0 });
    expect(mocks.userFindMany).not.toHaveBeenCalled();
  });

  test("22:00 (İstanbul) → hiçbir şey yapmaz", async () => {
    await runCoachReports(at("2026-12-14T19:00:00Z"));
    expect(mocks.userFindMany).not.toHaveBeenCalled();
  });

  test("20:00 (İstanbul) → rapor oluşur ve Telegram'a gider", async () => {
    const res = await runCoachReports(at("2026-12-14T17:00:00Z"));
    expect(res).toEqual({ created: 1, sent: 1, skipped: 0 });
    expect(mocks.reportCreate.mock.calls[0][0].data).toMatchObject({ userId: "p1", day: "2026-12-14" });
    expect(mocks.sendTelegram).toHaveBeenCalledTimes(1);
    expect(mocks.sendTelegram.mock.calls[0][1]).toContain("GÜNÜN ÖZETİ");
    expect(mocks.reportUpdateMany).toHaveBeenCalledTimes(1);
  });

  test("bugünkü rapor zaten gönderilmişse ikinci rapor / mesaj YOK", async () => {
    mocks.reportFindMany.mockResolvedValue([{ id: "rep1", userId: "p1", text: "x", sentAt: new Date() }]);
    const res = await runCoachReports(at("2026-12-14T17:05:00Z"));
    expect(res).toEqual({ created: 0, sent: 0, skipped: 0 });
    expect(mocks.reportCreate).not.toHaveBeenCalled();
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
  });

  test("eşzamanlı koşu benzersiz anahtara takılırsa mesaj gönderilmez", async () => {
    mocks.reportCreate.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    const res = await runCoachReports(at("2026-12-14T17:00:00Z"));
    expect(res.sent).toBe(0);
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
  });

  test("rapor var ama gönderilememişse (Telegram sonradan bağlandı) yeniden denenir, yeniden üretilmez", async () => {
    mocks.reportFindMany.mockResolvedValue([{ id: "rep1", userId: "p1", text: "kayıtlı metin", sentAt: null }]);
    const res = await runCoachReports(at("2026-12-14T17:10:00Z"));
    expect(res).toEqual({ created: 0, sent: 1, skipped: 0 });
    expect(mocks.reportCreate).not.toHaveBeenCalled();
    expect(mocks.sendTelegram.mock.calls[0][1]).toContain("kayıtlı metin");
  });

  test("koç bildirimi kapalı partner atlanır", async () => {
    mocks.userFindMany.mockResolvedValue([{ id: "p1", telegramChatId: "999", partnerNotifyPrefs: { coach: false } }]);
    const res = await runCoachReports(at("2026-12-14T17:00:00Z"));
    expect(res).toEqual({ created: 0, sent: 0, skipped: 0 });
    expect(mocks.reportCreate).not.toHaveBeenCalled();
  });

  test("Telegram bağlı değilse rapor panelde saklanır, mesaj gitmez", async () => {
    mocks.userFindMany.mockResolvedValue([{ id: "p1", telegramChatId: null, partnerNotifyPrefs: null }]);
    const res = await runCoachReports(at("2026-12-14T17:00:00Z"));
    expect(res).toEqual({ created: 1, sent: 0, skipped: 1 });
    expect(mocks.sendTelegram).not.toHaveBeenCalled();
  });

  test("partnerler 50'lik gruplarla sayfalanır", async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({ id: `p${String(i).padStart(2, "0")}`, telegramChatId: null, partnerNotifyPrefs: { coach: false } }));
    mocks.userFindMany.mockResolvedValueOnce(page).mockResolvedValueOnce([]);
    await runCoachReports(at("2026-12-14T17:00:00Z"));
    expect(mocks.userFindMany).toHaveBeenCalledTimes(2);
    expect(mocks.userFindMany.mock.calls[0][0]).toMatchObject({ take: 50, where: { isAffiliate: true } });
    expect(mocks.userFindMany.mock.calls[1][0]).toMatchObject({ cursor: { id: "p49" }, skip: 1 });
  });
});

describe("şablon metin (API anahtarı yok)", () => {
  test("anahtar yokken yapay zeka çağrılmaz, dört başlık şablondan gelir", async () => {
    const text = await generateCoachText(STATS);
    for (const h of ["GÜNÜN ÖZETİ", "İYİ GİDEN", "YARIN İÇİN 3 ADIM", "DÜRTÜLECEKLER"]) expect(text).toContain(h);
    expect(text).toContain("Mehmet");
    expect(text).toContain("Ayşe 11:00");
    expect(text.length).toBeLessThanOrEqual(MAX_COACH_CHARS);
  });

  test("boş gün için de makul metin üretir", () => {
    const text = templateCoachText({ ...STATS, calls: 0, outcomes: {}, sold: 0, appointmentsMade: 0, openLeads: 0, appointmentsTomorrow: [], stale: [] });
    expect(text).toContain("Bugün görüşme yok");
    expect(text).toContain("Havuzdan yeni numara al");
    expect(text).toContain("Dürtülecek kimse yok");
  });

  test("telefon ya da e-posta metne sızmaz", () => {
    const text = templateCoachText({ ...STATS, stale: [safeName("905551234567"), safeName("ali@x.com")] });
    expect(text).not.toMatch(/\d{6,}/);
    expect(text).not.toContain("@");
  });

  test("1200 karakteri aşmaz", () => {
    expect(clampText("a".repeat(5000)).length).toBe(MAX_COACH_CHARS);
  });
});

describe("summarizeLeads", () => {
  const NOW = at("2026-12-14T17:00:00Z");
  test("2+ gündür aranmayan 'claimed' numara dürtülecek; yeni üstlenilen değil", () => {
    const r = summarizeLeads(
      [
        { name: "Eski", status: "claimed", claimedAt: at("2026-12-10T10:00:00Z"), appointmentAt: null, lastCallAt: null },
        { name: "Yeni", status: "claimed", claimedAt: at("2026-12-14T10:00:00Z"), appointmentAt: null, lastCallAt: null },
        { name: "Aradım", status: "claimed", claimedAt: at("2026-12-01T10:00:00Z"), appointmentAt: null, lastCallAt: at("2026-12-14T09:00:00Z") },
      ],
      "2026-12-14",
      NOW
    );
    expect(r.stale).toEqual(["Eski"]);
    expect(r.openLeads).toBe(3);
  });

  test("randevular İstanbul gününe göre bugün/yarın ayrılır", () => {
    const r = summarizeLeads(
      [
        { name: "Bugün", status: "appointment", claimedAt: null, appointmentAt: at("2026-12-14T18:00:00Z"), lastCallAt: null }, // 21:00
        { name: "Yarın", status: "appointment", claimedAt: null, appointmentAt: at("2026-12-14T21:30:00Z"), lastCallAt: null }, // 00:30 ertesi gün
      ],
      "2026-12-14",
      NOW
    );
    expect(r.appointmentsToday).toEqual([{ name: "Bugün", timeHm: "21:00" }]);
    expect(r.appointmentsTomorrow).toEqual([{ name: "Yarın", timeHm: "00:30" }]);
  });
});
