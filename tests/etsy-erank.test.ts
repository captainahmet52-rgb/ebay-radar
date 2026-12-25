import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ auth: vi.fn(), touch: vi.fn(), next: vi.fn() }));
vi.mock("@/lib/scanner/agents", () => ({ authenticateScanner: m.auth, touchAgent: m.touch }));
vi.mock("@/lib/etsy/erank", () => ({ nextKeyword: m.next, saveResult: vi.fn(), releaseAgentKeywords: vi.fn() }));

import { POST } from "@/app/api/scanner/erank/route";
import { FALLBACK_DAILY_CAP, GAP_SPREAD_MS, isGoodKeyword, MIN_GAP_MS, paceWaitMs, parseErankPayload, quotaExhausted } from "@/lib/etsy/erank-core";
import { buildEtsyCopyPrompt } from "@/lib/etsy/photo-core";

const NOW = new Date("2026-12-25T12:00:00Z");

describe("eRank ayrıştırma ve iyi kelime", () => {
  it("order_value ve kelimeye göre haritaları okur; eksik rakam 0 değil null", () => {
    const rows = parseErankPayload("fox keychain", {
      related: { data: [{ keyword: "Fox Keychain", avg_searches: { order_value: 500 }, competition: { order_value: 9 } }, { keyword: "fox charm", avg_searches: { order_value: "abc" }, competition: 10 }, { keyword: "x" }, null] },
      competition: { "fox keychain": { order_value: 1200 } },
      difficulty: { "fox keychain": 35 },
    });
    expect(rows).toEqual([
      { keyword: "fox keychain", avgSearches: 500, avgClicks: null, ctr: null, competition: 1200, difficulty: 35 },
      { keyword: "fox charm", avgSearches: null, avgClicks: null, ctr: null, competition: 10, difficulty: null },
    ]);
    expect(rows.map(isGoodKeyword)).toEqual([true, false]);
  });
  it("bozuk yapıda boş döner", () => {
    expect(parseErankPayload("a", { related: "x", near: 5, competition: [1] })).toEqual([]);
  });
});

describe("eRank hak ve hız", () => {
  const base = { countDay: "2026-12-25", todayCount: 0, quotaUsed: 10, quotaLimit: 10 };
  it("hak bitince bugün durur, ertesi gün açılır", () => {
    expect(quotaExhausted(base, NOW)).toBe(true);
    expect(quotaExhausted(base, new Date("2026-12-26T00:00:01Z"))).toBe(false);
    expect(quotaExhausted({ ...base, quotaUsed: 3 }, NOW)).toBe(false);
    expect(quotaExhausted({ ...base, quotaUsed: null, quotaLimit: null, todayCount: FALLBACK_DAILY_CAP }, NOW)).toBe(true);
  });
  it("aramalar arası en az 3 dakika", () => {
    expect(paceWaitMs(null, NOW)).toBe(0);
    expect(paceWaitMs(NOW, NOW)).toBeGreaterThanOrEqual(MIN_GAP_MS);
    expect(paceWaitMs(new Date(NOW.getTime() - MIN_GAP_MS - GAP_SPREAD_MS), NOW)).toBe(0);
  });
});

describe("/api/scanner/erank yetki", () => {
  const call = () => POST(new NextRequest("http://x/api/scanner/erank", { method: "POST", body: JSON.stringify({ a: "next" }) }));
  beforeEach(() => {
    vi.clearAllMocks();
    m.touch.mockImplementation(async (a) => a);
    m.next.mockResolvedValue({ action: "wait", reason: "-", seconds: 60 });
  });
  it("anahtarsız 401, başka rol 403, erank 200", async () => {
    m.auth.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(401);
    m.auth.mockResolvedValueOnce({ id: "a", role: "etsy_rank" });
    expect((await call()).status).toBe(403);
    expect(m.next).not.toHaveBeenCalled();
    m.auth.mockResolvedValueOnce({ id: "a", role: "erank", name: "K" });
    expect((await call()).status).toBe(200);
  });
});

describe("yazı istemi", () => {
  it("kelime yokken aynen eskisi, varken yalnız ek satır", () => {
    const plain = buildEtsyCopyPrompt("wool");
    expect(buildEtsyCopyPrompt("wool", [])).toBe(plain);
    expect(plain.endsWith('Return ONLY JSON: {"title":"...","description":"...","tags":["...", "..."]}')).toBe(true);
    const withKw = buildEtsyCopyPrompt("wool", ["fox keychain"]);
    expect(withKw.startsWith(plain)).toBe(true);
    expect(withKw).toContain("truly fit");
  });
});
