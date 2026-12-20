import { describe, expect, it } from "vitest";
import { ALERT_TEXT, buildAlerts, decideAlert, roleHasWork, STUCK_MS } from "@/lib/kaptan/agent-alert";

// buildAlerts gerçek PROCESS_START'a bakar; sabit tarih zamanla onun gerisinde kalır.
const now = new Date(Date.now() + 24 * 3600_000);
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const base = { liveness: "working" as const, createdAt: ago(5 * 3600_000), lastWorkAt: ago(20 * MIN) as Date | null, hasWork: true };

describe("decideAlert", () => {
  it("captcha durumu → captcha, iş/son iş ne olursa olsun", () => {
    expect(decideAlert({ ...base, liveness: "captcha", lastWorkAt: ago(MIN) }, now)).toBe("captcha");
    expect(decideAlert({ ...base, liveness: "resting", hasWork: false }, now)).toBe("captcha");
  });
  it("nabız taze + iş var + 15+ dk iş yok → stuck", () => {
    expect(decideAlert(base, now)).toBe("stuck");
    expect(decideAlert({ ...base, lastWorkAt: ago(STUCK_MS) }, now)).toBe("stuck");
  });
  it("kayıt hiç yok (Redis'te son iş yok) ve eklenti eskiyse → stuck", () => {
    expect(decideAlert({ ...base, lastWorkAt: null }, now)).toBe("stuck");
  });
  it("son iş 15 dk içindeyse → ok", () => {
    expect(decideAlert({ ...base, lastWorkAt: ago(14 * MIN) }, now)).toBeNull();
  });
  it("yapılacak iş yoksa → takılmış sayılmaz", () => {
    expect(decideAlert({ ...base, hasWork: false }, now)).toBeNull();
  });
  it("yeni eklenti (15 dk'dan genç) → takılmış sayılmaz", () => {
    expect(decideAlert({ ...base, createdAt: ago(10 * MIN), lastWorkAt: null }, now)).toBeNull();
  });
  it("nabız bayatsa / durduruldu → stuck değil (Gecikti/Kapalı kendi yolunda)", () => {
    for (const liveness of ["late", "down", "disabled", "never"] as const) expect(decideAlert({ ...base, liveness }, now)).toBeNull();
  });
  it("captcha önceliği stuck'tan yüksek", () => {
    expect(decideAlert({ ...base, liveness: "captcha" }, now)).toBe("captcha");
  });
  it("rol eşiği: stok 60 dk, ASIN 25 dk; watchSince öncesi sayılmaz", () => {
    expect(decideAlert({ ...base, role: "stock", lastWorkAt: ago(30 * MIN) }, now)).toBeNull();
    expect(decideAlert({ ...base, role: "stock", lastWorkAt: ago(61 * MIN) }, now)).toBe("stuck");
    expect(decideAlert({ ...base, role: "asin", lastWorkAt: ago(20 * MIN) }, now)).toBeNull();
    expect(decideAlert({ ...base, role: "asin", lastWorkAt: ago(26 * MIN) }, now)).toBe("stuck");
    expect(decideAlert({ ...base, lastWorkAt: null, watchSince: ago(5 * MIN) }, now)).toBeNull();
  });
  it("mesajlar", () => {
    expect(ALERT_TEXT.captcha).toContain("RDP");
    expect(ALERT_TEXT.stuck).toContain("Takıldı");
  });
});

describe("roleHasWork / buildAlerts", () => {
  const cap = [
    { role: "stock" as const, market: "US" as const, workload: 40, backlog: 0 },
    { role: "asin" as const, market: "US" as const, workload: 0, backlog: 0 },
    { role: "product" as const, market: "UK" as const, workload: 9, backlog: 9 },
  ];
  it("stok: takipteki ürün; asin/ürün: kuyruk > 0", () => {
    expect(roleHasWork("stock", "US", cap)).toBe(true);
    expect(roleHasWork("asin", "US", cap)).toBe(false);
    expect(roleHasWork("product", "UK", cap)).toBe(true);
    expect(roleHasWork("product", "US", cap)).toBe(false);
  });
  it("yalnız uyarılı eklentileri döner", () => {
    const rows = [
      { id: "a", role: "stock", market: "US", createdAt: ago(3600_000), liveness: "working" as const },
      { id: "b", role: "stock", market: "US", createdAt: ago(3600_000), liveness: "working" as const },
      { id: "c", role: "asin", market: "US", createdAt: ago(3600_000), liveness: "working" as const },
      { id: "d", role: "stock", market: "US", createdAt: ago(3600_000), liveness: "captcha" as const },
    ];
    const out = buildAlerts(rows, cap, new Map([["b", ago(MIN)]]), now);
    expect(Object.fromEntries(out)).toEqual({ a: "stuck", d: "captcha" });
  });
});
