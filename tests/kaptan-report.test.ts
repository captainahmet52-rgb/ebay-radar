import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  kaptanDailyReport: { findUnique: vi.fn(), upsert: vi.fn(), findMany: vi.fn() },
  user: { findUnique: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const notify = vi.hoisted(() => ({ notifyOwner: vi.fn() }));
vi.mock("@/lib/ops/notify", () => notify);

import { addDays, firstNameFromEmail, istanbulDay, istanbulHour, mondayOf, weekDays, weekdayIndex } from "@/lib/kaptan/day";
import { buildWeek, emptyReport, getReport, reportPatchSchema, saveReport, submitReport, summaryText } from "@/lib/kaptan/report";

describe("day yardımcıları (İstanbul)", () => {
  it("istanbulDay gece yarısı sonrası ertesi güne geçer (UTC+3)", () => {
    expect(istanbulDay(new Date("2026-12-12T20:59:00Z"))).toBe("2026-12-12");
    expect(istanbulDay(new Date("2026-12-12T21:00:00Z"))).toBe("2026-12-13");
    expect(istanbulHour(new Date("2026-12-12T21:00:00Z"))).toBe(0);
    expect(istanbulHour(new Date("2026-12-13T14:30:00Z"))).toBe(17);
  });

  it("hafta Pazartesi başlar", () => {
    expect(weekdayIndex("2026-12-13")).toBe(6); // Pazar
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("weekDays this / last 7 gün", () => {
    expect(weekDays("2026-12-09", "this")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(weekDays("2026-12-09", "last")[0]).toBe("2026-11-30");
    expect(weekDays("2026-12-09", "last")[6]).toBe("2026-12-06");
  });

  it("firstNameFromEmail", () => {
    expect(firstNameFromEmail("ahmet.kadir42@x.com")).toBe("Ahmet");
    expect(firstNameFromEmail("123@x.com")).toBe("Kaptan");
    expect(firstNameFromEmail(null)).toBe("Kaptan");
  });
});

describe("reportPatchSchema", () => {
  it("geçerli kısmi gövde geçer", () => {
    expect(reportPatchSchema.safeParse({ callsTalked: 5, whatsappMinutes: 30, percentDone: 80, completed: true, callNotes: null }).success).toBe(true);
    expect(reportPatchSchema.safeParse({}).success).toBe(true);
  });

  it("negatif / ondalık / büyük sayıyı reddeder", () => {
    expect(reportPatchSchema.safeParse({ callsTalked: -1 }).success).toBe(false);
    expect(reportPatchSchema.safeParse({ salesCount: 1.5 }).success).toBe(false);
    expect(reportPatchSchema.safeParse({ whatsappReplied: 10_001 }).success).toBe(false);
  });

  it("yüzde 0-100 dışını reddeder", () => {
    expect(reportPatchSchema.safeParse({ percentDone: 101 }).success).toBe(false);
    expect(reportPatchSchema.safeParse({ percentDone: -5 }).success).toBe(false);
    expect(reportPatchSchema.safeParse({ percentDone: 100 }).success).toBe(true);
  });

  it("whatsappMinutes yalnız 0 / 30 / 60", () => {
    for (const ok of [0, 30, 60]) expect(reportPatchSchema.safeParse({ whatsappMinutes: ok }).success).toBe(true);
    for (const bad of [15, 45, 90, "30"]) expect(reportPatchSchema.safeParse({ whatsappMinutes: bad }).success).toBe(false);
  });

  it("metin 2000 karakteri aşamaz", () => {
    expect(reportPatchSchema.safeParse({ opsNote: "a".repeat(2000) }).success).toBe(true);
    expect(reportPatchSchema.safeParse({ opsNote: "a".repeat(2001) }).success).toBe(false);
    expect(reportPatchSchema.safeParse({ callNotes: "b".repeat(2001) }).success).toBe(false);
  });

  it("bilinmeyen alan (ör. userId, day) reddedilir", () => {
    expect(reportPatchSchema.safeParse({ userId: "x" }).success).toBe(false);
    expect(reportPatchSchema.safeParse({ day: "2020-01-01" }).success).toBe(false);
  });
});

describe("buildWeek", () => {
  const today = "2026-12-09"; // Çarşamba
  const rows = [
    { day: "2026-12-07", callsTalked: 10, salesCount: 1, whatsappMinutes: 60, whatsappReplied: 7, callNotes: "Ali aradı", opsNote: null, submittedAt: new Date() },
    { day: "2026-12-08", callsTalked: 4, salesCount: 0, whatsappMinutes: 0, whatsappReplied: 0, callNotes: null, opsNote: "2 eklenti açtım", submittedAt: null },
  ];

  it("Pzt-Paz 7 satır, yazıldı yalnız gönderilen günde", () => {
    const w = buildWeek("this", today, rows, 3);
    expect(w.rows.map((r) => r.weekday)).toEqual(["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"]);
    expect(w.rows[0].written).toBe(true);
    expect(w.rows[1].written).toBe(false);
    expect(w.rows[1].callsTalked).toBe(4);
    expect(w.rows[1].note).toBe("2 eklenti açtım");
    expect(w.rows[0].note).toBe("Ali aradı");
  });

  it("gelecek günler işaretlenir, toplamlar doğru", () => {
    const w = buildWeek("this", today, rows, 3);
    expect(w.rows.filter((r) => r.isFuture)).toHaveLength(4);
    expect(w.totals).toEqual({ daysWritten: 1, callsTalked: 14, salesCount: 1, whatsappDays: 1, whatsappReplied: 7 });
    expect(w.salesTarget).toBe(3);
  });

  it("geçen hafta hiçbiri gelecek değil, boş veri sıfır", () => {
    const w = buildWeek("last", today, [], null);
    expect(w.rows[0].day).toBe("2026-11-30");
    expect(w.rows.some((r) => r.isFuture)).toBe(false);
    expect(w.totals.daysWritten).toBe(0);
    expect(w.salesTarget).toBeNull();
  });
});

describe("kayıt / gönderme", () => {
  beforeEach(() => vi.clearAllMocks());

  const row = {
    day: "2026-12-13",
    callsTalked: 12,
    salesCount: 2,
    callNotes: null,
    whatsappMinutes: 60,
    whatsappReplied: 9,
    opsNote: null,
    percentDone: 90,
    completed: true,
    submittedAt: new Date("2026-12-13T16:00:00Z"),
  };

  it("kayıt yoksa varsayılan döner", async () => {
    db.kaptanDailyReport.findUnique.mockResolvedValue(null);
    expect(await getReport("u1", "2026-12-13")).toEqual(emptyReport("2026-12-13"));
  });

  it("saveReport yalnız gelen alanı yazar, boş metni null yapar", async () => {
    db.kaptanDailyReport.upsert.mockResolvedValue({ ...row, submittedAt: null });
    await saveReport("u1", "2026-12-13", { callsTalked: 3, callNotes: "  " });
    const arg = db.kaptanDailyReport.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ userId_day: { userId: "u1", day: "2026-12-13" } });
    expect(arg.update).toEqual({ callsTalked: 3, callNotes: null });
    expect(arg.update).not.toHaveProperty("submittedAt");
  });

  it("submitReport submittedAt yazar ve sahibe kısa özet gönderir (not metni yok)", async () => {
    db.kaptanDailyReport.upsert.mockResolvedValue(row);
    db.user.findUnique.mockResolvedValue({ email: "ahmet@x.com" });
    const now = new Date("2026-12-13T16:00:00Z");
    const v = await submitReport("u1", "2026-12-13", { callNotes: "0555 123 45 67 aradı" }, now);
    expect(db.kaptanDailyReport.upsert.mock.calls[0][0].update.submittedAt).toBe(now);
    expect(v.submittedAt).toBe(row.submittedAt.toISOString());
    expect(notify.notifyOwner).toHaveBeenCalledTimes(1);
    const [level, text] = notify.notifyOwner.mock.calls[0];
    expect(level).toBe("summary");
    expect(text).toContain("12 kişiyle konuştu");
    expect(text).not.toContain("0555");
  });

  it("bildirim hata verse bile rapor kaydedilmiş döner", async () => {
    db.kaptanDailyReport.upsert.mockResolvedValue(row);
    db.user.findUnique.mockResolvedValue({ email: "a@x.com" });
    notify.notifyOwner.mockRejectedValue(new Error("tg down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(submitReport("u1", "2026-12-13", {})).resolves.toMatchObject({ completed: true });
    spy.mockRestore();
  });

  it("summaryText WhatsApp'a bakılmadıysa bunu söyler", () => {
    const t = summaryText("Ahmet", "2026-12-13", { ...emptyReport("2026-12-13"), percentDone: 40 });
    expect(t).toContain("WhatsApp'a bakmadı");
    expect(t).toContain("%40");
    expect(t).toContain("tamamlamadı");
  });
});
