import { describe, test, expect } from "vitest";
import { noteError, noteRequired, PARTNER_NOTE_MIN } from "@/lib/partner/sales-rules";
import { isPrefEnabled } from "@/lib/partner/notify-pref";

describe("noteError", () => {
  test("açmadı ve yanlış numarada not zorunlu değil", () => {
    expect(noteRequired("no_answer")).toBe(false);
    expect(noteError("no_answer", undefined)).toBeNull();
    expect(noteError("wrong_number", "")).toBeNull();
  });
  test("anlamlı sonuçlarda 30 karakterden kısa not reddedilir", () => {
    expect(noteError("sold", "kısa")).toContain(String(PARTNER_NOTE_MIN));
    expect(noteError("appointment", undefined)).not.toBeNull();
  });
  test("30 karakter ve üstü kabul edilir", () => {
    expect(noteError("call_back", "x".repeat(PARTNER_NOTE_MIN))).toBeNull();
  });
});

describe("isPrefEnabled", () => {
  test("varsayılan açık; yalnız açıkça false kapalı", () => {
    expect(isPrefEnabled(null, "coach")).toBe(true);
    expect(isPrefEnabled({}, "reminder")).toBe(true);
    expect(isPrefEnabled({ coach: false }, "coach")).toBe(false);
    expect(isPrefEnabled({ coach: false }, "reminder")).toBe(true);
    expect(isPrefEnabled([], "coach")).toBe(true);
  });
});
