import { describe, test, expect } from "vitest";
import {
  buildSchedule,
  computeNextRunAt,
  occursOnDay,
  reminderCreateSchema,
  istanbulInstant,
  dayKeyToIndex,
  type ReminderSchedule,
} from "@/lib/partner/reminders-core";

// İstanbul = UTC+3. "2026-12-14 10:00 İstanbul" = 07:00Z
const tr = (day: string, hm: string) => istanbulInstant(dayKeyToIndex(day) as number, hm);
const sched = (over: Partial<ReminderSchedule> & { repeat: string; nextRunAt: Date }): ReminderSchedule => ({
  weekdays: [],
  everyNDays: null,
  timeHm: "10:00",
  ...over,
});

describe("istanbulInstant", () => {
  test("İstanbul saatini UTC+3'ten çevirir", () => {
    expect(tr("2026-12-14", "10:00").toISOString()).toBe("2026-12-14T07:00:00.000Z");
    expect(tr("2026-12-14", "01:30").toISOString()).toBe("2026-12-13T22:30:00.000Z");
  });
});

describe("computeNextRunAt", () => {
  test("tek seferlik → gönderimden sonra null", () => {
    const r = sched({ repeat: "once", nextRunAt: tr("2026-12-14", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-14", "10:01"))).toBeNull();
  });

  test("her gün → ertesi gün aynı saat", () => {
    const r = sched({ repeat: "daily", nextRunAt: tr("2026-12-14", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-14", "10:01"))).toEqual(tr("2026-12-15", "10:00"));
  });

  test("her gün → worker uzun süre kapalı kalsa bile tek sonraki an (toplu gönderim yok)", () => {
    const r = sched({ repeat: "daily", nextRunAt: tr("2026-12-01", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-14", "12:00"))).toEqual(tr("2026-12-15", "10:00"));
  });

  test("gün içinde saat henüz gelmediyse aynı gün", () => {
    const r = sched({ repeat: "daily", nextRunAt: tr("2026-12-13", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-14", "09:00"))).toEqual(tr("2026-12-14", "10:00"));
  });

  test("her hafta → 7 gün sonra", () => {
    // 2026-12-14 Pazartesi (dow 1)
    const r = sched({ repeat: "weekly", weekdays: [1], nextRunAt: tr("2026-12-14", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-14", "10:00"))).toEqual(tr("2026-12-21", "10:00"));
  });

  test("belirli günler → sonraki seçili gün, hafta sonunu aşar (Cumartesi → Pazartesi)", () => {
    const r = sched({ repeat: "weekdays", weekdays: [1, 3], nextRunAt: tr("2026-12-14", "10:00") }); // Pzt+Çar
    expect(computeNextRunAt(r, tr("2026-12-14", "10:00"))).toEqual(tr("2026-12-16", "10:00")); // Çarşamba
    const wrap = sched({ repeat: "weekdays", weekdays: [1, 3], nextRunAt: tr("2026-12-16", "10:00") });
    expect(computeNextRunAt(wrap, tr("2026-12-16", "10:00"))).toEqual(tr("2026-12-21", "10:00")); // Çar → gelecek Pzt
  });

  test("belirli günler → Pazar (0) ve Cumartesi (6) doğru", () => {
    const r = sched({ repeat: "weekdays", weekdays: [0, 6], nextRunAt: tr("2026-12-12", "10:00") }); // Cumartesi
    expect(computeNextRunAt(r, tr("2026-12-12", "10:00"))).toEqual(tr("2026-12-13", "10:00")); // Pazar
  });

  test("her ay → ayın 31'i kısa ayda ayın son gününe iner, sonra yine 31", () => {
    const jan = sched({ repeat: "monthly", weekdays: [31], nextRunAt: tr("2026-01-31", "10:00") });
    const feb = computeNextRunAt(jan, tr("2026-01-31", "10:00"));
    expect(feb).toEqual(tr("2026-02-28", "10:00"));
    const mar = computeNextRunAt(sched({ repeat: "monthly", weekdays: [31], nextRunAt: feb as Date }), feb as Date);
    expect(mar).toEqual(tr("2026-03-31", "10:00"));
  });

  test("her ay → artık yılda Şubat 29", () => {
    const r = sched({ repeat: "monthly", weekdays: [31], nextRunAt: tr("2028-01-31", "10:00") });
    expect(computeNextRunAt(r, tr("2028-01-31", "10:00"))).toEqual(tr("2028-02-29", "10:00"));
  });

  test("her ay → yıl sonu Aralık → Ocak", () => {
    const r = sched({ repeat: "monthly", weekdays: [15], nextRunAt: tr("2026-12-15", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-15", "10:00"))).toEqual(tr("2027-01-15", "10:00"));
  });

  test("her yıl → bir yıl sonra; 29 Şubat artık olmayan yılda 28 Şubat", () => {
    const r = sched({ repeat: "yearly", weekdays: [3, 14], nextRunAt: tr("2026-03-14", "10:00") });
    expect(computeNextRunAt(r, tr("2026-03-14", "10:00"))).toEqual(tr("2027-03-14", "10:00"));
    const leap = sched({ repeat: "yearly", weekdays: [2, 29], nextRunAt: tr("2028-02-29", "10:00") });
    expect(computeNextRunAt(leap, tr("2028-02-29", "10:00"))).toEqual(tr("2029-02-28", "10:00"));
  });

  test("her X günde bir → n gün ilerler, kaçırılan turlar atlanır", () => {
    const r = sched({ repeat: "every_n_days", everyNDays: 3, nextRunAt: tr("2026-12-14", "10:00") });
    expect(computeNextRunAt(r, tr("2026-12-14", "10:00"))).toEqual(tr("2026-12-17", "10:00"));
    // 10 gün sonra uyanırsa: 14,17,20,23 → 23 geçmiş, sıradaki 26
    expect(computeNextRunAt(r, tr("2026-12-24", "00:00"))).toEqual(tr("2026-12-26", "10:00"));
  });

  test("geçersiz saat ya da bilinmeyen tür → null", () => {
    expect(computeNextRunAt(sched({ repeat: "daily", timeHm: "25:00", nextRunAt: tr("2026-12-14", "10:00") }), tr("2026-12-14", "10:00"))).toBeNull();
    expect(computeNextRunAt(sched({ repeat: "bogus", nextRunAt: tr("2026-12-14", "10:00") }), tr("2026-12-14", "10:00"))).toBeNull();
  });

  test("gece yarısına yakın saat doğru İstanbul gününe düşer", () => {
    const r = sched({ repeat: "daily", timeHm: "00:30", nextRunAt: tr("2026-12-14", "00:30") });
    expect(computeNextRunAt(r, tr("2026-12-14", "00:30"))?.toISOString()).toBe("2026-12-14T21:30:00.000Z");
  });
});

describe("buildSchedule", () => {
  const NOW = tr("2026-12-14", "12:00");

  test("tek seferlik gelecekte → o an", () => {
    const r = buildSchedule({ repeat: "once", startDate: "2026-12-15", timeHm: "09:00" }, NOW);
    expect(r.ok && r.value.nextRunAt).toEqual(tr("2026-12-15", "09:00"));
  });

  test("tek seferlik geçmişte → hata", () => {
    const r = buildSchedule({ repeat: "once", startDate: "2026-12-14", timeHm: "09:00" }, NOW);
    expect(r).toEqual({ ok: false, error: "Geçmiş bir zamana hatırlatma kurulamaz" });
  });

  test("runAt (ISO) İstanbul gün/saatine çevrilir", () => {
    const r = buildSchedule({ repeat: "once", runAt: "2026-12-14T17:00:00.000Z" }, NOW); // 20:00 İstanbul
    expect(r.ok && r.value.timeHm).toBe("20:00");
  });

  test("her gün: bugünkü saat geçtiyse yarın", () => {
    const r = buildSchedule({ repeat: "daily", startDate: "2026-12-14", timeHm: "09:00" }, NOW);
    expect(r.ok && r.value.nextRunAt).toEqual(tr("2026-12-15", "09:00"));
  });

  test("her hafta: başlangıç gününün haftanın gününü saklar", () => {
    const r = buildSchedule({ repeat: "weekly", startDate: "2026-12-16", timeHm: "09:00" }, NOW); // Çarşamba
    expect(r.ok && r.value.weekdays).toEqual([3]);
    expect(r.ok && r.value.nextRunAt).toEqual(tr("2026-12-16", "09:00"));
  });

  test("belirli günler: başlangıç günü seçili değilse sonraki seçili gün; boşsa hata", () => {
    const ok = buildSchedule({ repeat: "weekdays", weekdays: [5, 1], startDate: "2026-12-14", timeHm: "13:00" }, NOW); // Pzt 13:00 henüz gelmedi
    expect(ok.ok && ok.value.weekdays).toEqual([1, 5]);
    expect(ok.ok && ok.value.nextRunAt).toEqual(tr("2026-12-14", "13:00"));
    expect(buildSchedule({ repeat: "weekdays", weekdays: [], startDate: "2026-12-14", timeHm: "13:00" }, NOW).ok).toBe(false);
  });

  test("her ay: başlangıç gününün ayın gününü saklar (31)", () => {
    const r = buildSchedule({ repeat: "monthly", startDate: "2026-12-31", timeHm: "09:00" }, NOW);
    expect(r.ok && r.value.weekdays).toEqual([31]);
  });

  test("her X günde bir: gün sayısı şart", () => {
    expect(buildSchedule({ repeat: "every_n_days", startDate: "2026-12-15", timeHm: "09:00" }, NOW).ok).toBe(false);
    const ok = buildSchedule({ repeat: "every_n_days", everyNDays: 4, startDate: "2026-12-15", timeHm: "09:00" }, NOW);
    expect(ok.ok && ok.value.everyNDays).toBe(4);
  });

  test("tarih/saat eksik ya da geçersiz → hata", () => {
    expect(buildSchedule({ repeat: "daily" }, NOW).ok).toBe(false);
    expect(buildSchedule({ repeat: "daily", startDate: "2026-02-31", timeHm: "09:00" }, NOW).ok).toBe(false);
  });

  test("saklı ayın günü düzenlemede korunur", () => {
    const r = buildSchedule({ repeat: "monthly", startDate: "2026-02-28", timeHm: "09:00", storedWeekdays: [31] }, tr("2026-02-01", "08:00"));
    expect(r.ok && r.value.weekdays).toEqual([31]);
  });
});

describe("occursOnDay", () => {
  test("tekrarlı kayıt başlangıçtan sonraki eşleşen günlerde görünür", () => {
    const r = sched({ repeat: "weekdays", weekdays: [1], nextRunAt: tr("2026-12-14", "10:00") });
    expect(occursOnDay(r, "2026-12-21")).toBe(true);
    expect(occursOnDay(r, "2026-12-22")).toBe(false);
    expect(occursOnDay(r, "2026-12-07")).toBe(false); // başlangıçtan önce
  });
});

describe("reminderCreateSchema", () => {
  test("başlık şart, uzun mesaj reddedilir", () => {
    expect(reminderCreateSchema.safeParse({ title: " ", repeat: "once" }).success).toBe(false);
    expect(reminderCreateSchema.safeParse({ title: "Ali'yi ara", repeat: "once", message: "x".repeat(1001) }).success).toBe(false);
    expect(reminderCreateSchema.safeParse({ title: "Ali'yi ara", repeat: "once", startDate: "2026-12-15", timeHm: "09:00" }).success).toBe(true);
  });
  test("geçersiz tür / gün / saat reddedilir", () => {
    expect(reminderCreateSchema.safeParse({ title: "a", repeat: "hourly" }).success).toBe(false);
    expect(reminderCreateSchema.safeParse({ title: "a", repeat: "weekdays", weekdays: [7] }).success).toBe(false);
    expect(reminderCreateSchema.safeParse({ title: "a", repeat: "once", timeHm: "9:00" }).success).toBe(false);
  });
});
