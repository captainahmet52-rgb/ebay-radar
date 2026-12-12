import { describe, expect, it } from "vitest";
import { agentLiveness, agoText, livenessReason, livenessText } from "@/lib/kaptan/agent-status";

const now = new Date("2026-12-13T12:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const base = { status: "active", restUntil: null as Date | null };

describe("agentLiveness", () => {
  it("durduruldu her şeyden önce gelir", () => {
    expect(agentLiveness({ ...base, status: "disabled", lastSeenAt: ago(MIN) }, now)).toBe("disabled");
  });
  it("captcha durumu son nabızdan bağımsız", () => {
    expect(agentLiveness({ ...base, status: "captcha", lastSeenAt: ago(MIN) }, now)).toBe("captcha");
  });
  it("dinlenme süresi sürüyorsa resting", () => {
    expect(agentLiveness({ status: "resting", restUntil: new Date(now.getTime() + MIN), lastSeenAt: ago(MIN) }, now)).toBe("resting");
  });
  it("dinlenme süresi dolduysa nabza göre hesaplanır", () => {
    expect(agentLiveness({ status: "resting", restUntil: ago(MIN), lastSeenAt: ago(MIN) }, now)).toBe("working");
    expect(agentLiveness({ status: "resting", restUntil: null, lastSeenAt: ago(40 * MIN) }, now)).toBe("down");
  });
  it("hiç görülmediyse never", () => {
    expect(agentLiveness({ ...base, lastSeenAt: null }, now)).toBe("never");
  });
  it("5 dakikadan yeni → working, tam 5 dk → late", () => {
    expect(agentLiveness({ ...base, lastSeenAt: ago(0) }, now)).toBe("working");
    expect(agentLiveness({ ...base, lastSeenAt: ago(5 * MIN - 1) }, now)).toBe("working");
    expect(agentLiveness({ ...base, lastSeenAt: ago(5 * MIN) }, now)).toBe("late");
  });
  it("30 dakikaya kadar late, sonrası down", () => {
    expect(agentLiveness({ ...base, lastSeenAt: ago(30 * MIN) }, now)).toBe("late");
    expect(agentLiveness({ ...base, lastSeenAt: ago(30 * MIN + 1) }, now)).toBe("down");
  });
});

describe("metinler", () => {
  it("geçen süreyi Türkçe yazar", () => {
    expect(agoText(ago(10_000), now)).toBe("şimdi");
    expect(agoText(ago(6 * MIN), now)).toBe("6 dk önce");
    expect(agoText(ago(120 * MIN), now)).toBe("2 sa önce");
    expect(agoText(ago(50 * 60 * MIN), now)).toBe("2 gün önce");
  });
  it("durum metinleri", () => {
    expect(livenessText("working", ago(10_000), now)).toBe("Çalışıyor · şimdi");
    expect(livenessText("late", ago(6 * MIN), now)).toBe("Gecikti · 6 dk önce");
    expect(livenessText("down", ago(120 * MIN), now)).toBe("Kapalı · 2 sa önce");
    expect(livenessText("resting", null, now)).toBe("Dinleniyor");
    expect(livenessText("captcha", null, now)).toBe("CAPTCHA");
    expect(livenessText("disabled", null, now)).toBe("Durduruldu");
  });
  it("CAPTCHA nedeni elle geçmeyi söyler, otomatik çözmeyi önermez", () => {
    const t = livenessReason("captcha", null, now);
    expect(t).toContain("ELLE");
    expect(t.toLowerCase()).not.toContain("otomatik");
  });
});
