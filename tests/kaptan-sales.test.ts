import { describe, test, expect } from "vitest";
import {
  APPOINTMENT_MAX_DAYS,
  MAX_OPEN_LEADS,
  applyOutcome,
  canClaimMore,
  createLeadSchema,
  istanbulDayStart,
  istanbulWeekStart,
  maskEmail,
  maskPhone,
  normalizePhone,
  outcomeSchema,
  saleMessage,
  sourceText,
  validateAppointment,
} from "@/lib/kaptan/sales-core";

const NOW = new Date("2026-12-14T09:00:00Z");
const DAY = 24 * 3600_000;
const claimed = (round = 1) => ({ status: "claimed" as const, round });

describe("normalizePhone", () => {
  test("yalnız rakam bırakır", () => {
    expect(normalizePhone("+90 (555) 123-45-67")).toBe("905551234567");
  });
  test("00 öneki atılır", () => {
    expect(normalizePhone("0090 555 123 45 67")).toBe("905551234567");
  });
  test("Türkiye kısa yazımı 90'a tamamlanır", () => {
    expect(normalizePhone("0555 123 45 67")).toBe("905551234567");
    expect(normalizePhone("5551234567")).toBe("905551234567");
  });
  test("10-15 hane dışı reddedilir", () => {
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("1".repeat(16))).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
});

describe("maskeleme", () => {
  test("telefon", () => {
    expect(maskPhone("905551234551")).toBe("9055 *** ** 51");
  });
  test("geçersiz telefon null", () => {
    expect(maskPhone("123")).toBeNull();
  });
  test("e-posta", () => {
    expect(maskEmail("ahmet@gmail.com")).toBe("a***@g***.com");
    expect(maskEmail("x@mail.co.uk")).toBe("x***@m***.uk");
  });
  test("maskeli çıktı gerçek değeri sızdırmaz", () => {
    expect(maskPhone("905551234551")).not.toContain("1234");
    expect(maskEmail("ahmet@gmail.com")).not.toContain("hmet");
  });
});

describe("applyOutcome", () => {
  test("açmadı → havuza döner, tur +1", () => {
    const r = applyOutcome(claimed(1), { outcome: "no_answer" }, NOW);
    expect(r).toMatchObject({ ok: true, patch: { status: "pool", round: 2, releaseClaim: true } });
  });
  test("3. turda açmadı → lost", () => {
    const r = applyOutcome(claimed(3), { outcome: "no_answer" }, NOW);
    expect(r).toMatchObject({ ok: true, patch: { status: "lost", round: 3, releaseClaim: false } });
  });
  test("sonra ara → claimed kalır", () => {
    const r = applyOutcome({ status: "appointment", round: 2 }, { outcome: "call_back" }, NOW);
    expect(r).toMatchObject({ ok: true, patch: { status: "claimed", round: 2, releaseClaim: false, appointmentAt: null } });
  });
  test("randevu gelecekte → appointment + tarih", () => {
    const at = new Date(NOW.getTime() + 2 * DAY);
    const r = applyOutcome(claimed(), { outcome: "appointment", appointmentAt: at }, NOW);
    expect(r).toMatchObject({ ok: true, patch: { status: "appointment", appointmentAt: at, remindedAt: null } });
  });
  test("randevu geçmişte / yok / 60 günden uzak → hata", () => {
    expect(applyOutcome(claimed(), { outcome: "appointment", appointmentAt: new Date(NOW.getTime() - 1000) }, NOW).ok).toBe(false);
    expect(applyOutcome(claimed(), { outcome: "appointment" }, NOW).ok).toBe(false);
    expect(applyOutcome(claimed(), { outcome: "appointment", appointmentAt: new Date(NOW.getTime() + 61 * DAY) }, NOW).ok).toBe(false);
  });
  test("satış → sold + bildirim", () => {
    const r = applyOutcome(claimed(), { outcome: "sold" }, NOW);
    expect(r).toMatchObject({ ok: true, notifySale: true, patch: { status: "sold" } });
  });
  test("ilgilenmiyor ve yanlış numara → lost, bildirim yok", () => {
    for (const outcome of ["not_interested", "wrong_number"] as const) {
      expect(applyOutcome(claimed(), { outcome }, NOW)).toMatchObject({ ok: true, notifySale: false, patch: { status: "lost" } });
    }
  });
  test("elde olmayan numaraya sonuç yazılamaz", () => {
    expect(applyOutcome({ status: "pool", round: 1 }, { outcome: "sold" }, NOW).ok).toBe(false);
    expect(applyOutcome({ status: "sold", round: 1 }, { outcome: "sold" }, NOW).ok).toBe(false);
  });
});

describe("validateAppointment sınırları", () => {
  test("tam 60 gün olur", () => {
    expect(validateAppointment(new Date(NOW.getTime() + APPOINTMENT_MAX_DAYS * DAY), NOW)).toBeNull();
  });
});

describe("üstlenme sınırı", () => {
  test("3 açık numaraya kadar", () => {
    expect(canClaimMore(0)).toBe(true);
    expect(canClaimMore(MAX_OPEN_LEADS - 1)).toBe(true);
    expect(canClaimMore(MAX_OPEN_LEADS)).toBe(false);
  });
});

describe("satış mesajı", () => {
  test("telefon/e-posta içermez, operatör ve pazar var", () => {
    const m = saleMessage("kaptan@x.com", "ebay");
    expect(m).toBe("💰 Satış: kaptan@x.com bir satış kapattı (eBay)");
    expect(m).not.toMatch(/\d{6,}/);
  });
});

describe("İstanbul gün/hafta", () => {
  test("gün başlangıcı UTC+3'e göre (21:30 UTC ertesi gün sayılır)", () => {
    expect(istanbulDayStart(new Date("2026-12-14T21:30:00Z")).toISOString()).toBe("2026-12-14T21:00:00.000Z");
    expect(istanbulDayStart(new Date("2026-12-14T20:59:00Z")).toISOString()).toBe("2026-12-13T21:00:00.000Z");
  });
  test("hafta Pazartesi başlar", () => {
    // 2026-12-16 Çarşamba → hafta başı Pazartesi 2026-12-14 00:00 TR = 13 Aralık 21:00 UTC
    expect(istanbulWeekStart(new Date("2026-12-16T10:00:00Z")).toISOString()).toBe("2026-12-13T21:00:00.000Z");
    // Pazar gecesi hâlâ önceki haftada
    expect(istanbulWeekStart(new Date("2026-12-13T10:00:00Z")).toISOString()).toBe("2026-12-06T21:00:00.000Z");
  });
});

describe("sourceText", () => {
  test("kayıt kaynağı metni", () => {
    expect(sourceText("signup")).toBe("Siteye kayıt oldu, paketi yok");
  });
});

describe("zod şemaları", () => {
  test("numara ekleme: telefon normalize edilir", () => {
    const r = createLeadSchema.parse({ name: " Ali ", phone: "0555 123 45 67", market: "etsy" });
    expect(r).toMatchObject({ name: "Ali", phone: "905551234567", market: "etsy" });
  });
  test("numara ekleme: boş e-posta kabul, kötü telefon red", () => {
    expect(createLeadSchema.safeParse({ name: "Ali", phone: "905551234567", email: "" }).success).toBe(true);
    expect(createLeadSchema.safeParse({ name: "Ali", phone: "12" }).success).toBe(false);
  });
  test("sonuç şeması: bilinmeyen sonuç red", () => {
    expect(outcomeSchema.safeParse({ outcome: "hack" }).success).toBe(false);
    expect(outcomeSchema.safeParse({ outcome: "appointment", appointmentAt: "2026-12-20T10:00:00.000Z" }).success).toBe(true);
  });
});
