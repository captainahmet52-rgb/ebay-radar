import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  agentDailyRate,
  computeCapacity,
  DEFAULT_PER_AGENT_DAILY,
  estimatePerAgentDaily,
  MAX_PER_AGENT_DAILY,
  MIN_PER_AGENT_DAILY,
  type AgentSample,
} from "@/lib/kaptan/capacity";

// 12:00 UTC → günün yarısı geçti
const now = new Date("2026-12-13T12:00:00.000Z");
const DAY = 86_400_000;

const fresh = (over: Partial<AgentSample> = {}): AgentSample => ({
  liveness: "working",
  todayCount: 0,
  totalCount: 0,
  createdAt: new Date(now.getTime() - 3600_000),
  ...over,
});

describe("agentDailyRate", () => {
  it("eski eklenti: toplam / yaş (gün)", () => {
    const a = fresh({ createdAt: new Date(now.getTime() - 4 * DAY), totalCount: 6000 });
    expect(agentDailyRate(a, now)).toBe(1500);
  });
  it("yeni eklenti: bugünkü iş / günün geçen kısmı", () => {
    expect(agentDailyRate(fresh({ todayCount: 600 }), now)).toBe(1200);
  });
  it("az veriyle ölçülemez", () => {
    expect(agentDailyRate(fresh({ todayCount: 10 }), now)).toBeNull();
    expect(agentDailyRate(fresh({ createdAt: new Date(now.getTime() - 5 * DAY), totalCount: 50 }), now)).toBeNull();
  });
  it("gün başında (ilk 6 saat) bugünkü sayıdan tahmin yapılmaz", () => {
    const early = new Date("2026-12-13T03:00:00.000Z");
    expect(agentDailyRate(fresh({ todayCount: 500, createdAt: new Date(early.getTime() - 3600_000) }), early)).toBeNull();
  });
});

describe("estimatePerAgentDaily", () => {
  it("yeterli ölçüm yoksa varsayılan 1500", () => {
    expect(estimatePerAgentDaily([], now)).toBe(DEFAULT_PER_AGENT_DAILY);
    expect(estimatePerAgentDaily([fresh({ todayCount: 600 })], now)).toBe(DEFAULT_PER_AGENT_DAILY);
  });
  it("kapalı eklentiler ölçüme girmez", () => {
    const list = [fresh({ todayCount: 900, liveness: "down" }), fresh({ todayCount: 900, liveness: "disabled" })];
    expect(estimatePerAgentDaily(list, now)).toBe(DEFAULT_PER_AGENT_DAILY);
  });
  it("en yoğun yarının medyanını alır", () => {
    // oranlar: 2400, 2000, 800, 600 → en yoğun yarı [2400, 2000] → medyan 2200
    const list = [1200, 1000, 400, 300].map((n) => fresh({ todayCount: n }));
    expect(estimatePerAgentDaily(list, now)).toBe(2200);
  });
  it("uç değerler kırpılır", () => {
    const high = [5000, 5000].map((n) => fresh({ todayCount: n }));
    expect(estimatePerAgentDaily(high, now)).toBe(MAX_PER_AGENT_DAILY);
    const low = [40, 40].map((n) => fresh({ todayCount: n }));
    expect(estimatePerAgentDaily(low, now)).toBe(MIN_PER_AGENT_DAILY);
  });
});

describe("computeCapacity", () => {
  const agents = (n: number, liveness: AgentSample["liveness"] = "working") => Array.from({ length: n }, () => fresh({ liveness }));

  it("hedef = ceil(iş yükü / günlük hız)", () => {
    const c = computeCapacity({ role: "stock", market: "US", agents: agents(2), workload: 3001, now });
    expect(c.perAgentDaily).toBe(1500);
    expect(c.target).toBe(3);
    expect(c.active).toBe(2);
    expect(c.enough).toBe(false);
  });
  it("tam bölünürse yuvarlama artmaz", () => {
    expect(computeCapacity({ role: "stock", market: "US", agents: agents(2), workload: 3000, now }).target).toBe(2);
    expect(computeCapacity({ role: "stock", market: "US", agents: agents(2), workload: 3000, now }).enough).toBe(true);
  });
  it("işi varsa en az 1 eklenti gerekir", () => {
    const c = computeCapacity({ role: "stock", market: "UK", agents: [], workload: 5, now });
    expect(c.target).toBe(1);
    expect(c.enough).toBe(false);
  });
  it("iş yoksa hedef 0 ve yeterli", () => {
    const c = computeCapacity({ role: "stock", market: "UK", agents: [], workload: 0, now });
    expect(c.target).toBe(0);
    expect(c.enough).toBe(true);
  });
  it("dinlenen eklenti açık sayılır, kapalı/durdurulan sayılmaz", () => {
    const list = [fresh({ liveness: "working" }), fresh({ liveness: "late" }), fresh({ liveness: "resting" }), fresh({ liveness: "down" }), fresh({ liveness: "disabled" }), fresh({ liveness: "captcha" })];
    const c = computeCapacity({ role: "stock", market: "US", agents: list, workload: 100, now });
    expect(c.active).toBe(3);
    expect(c.total).toBe(6);
  });
  it("ASIN toplayıcı: bekleyen arama varsa hedef 1", () => {
    expect(computeCapacity({ role: "asin", market: "US", agents: agents(0), workload: 4000, now }).target).toBe(1);
    expect(computeCapacity({ role: "asin", market: "US", agents: agents(1), workload: 4000, now }).enough).toBe(true);
    expect(computeCapacity({ role: "asin", market: "US", agents: agents(0), workload: 0, now }).target).toBe(0);
  });
  it("son 24 saatte yapılan işi toplar", () => {
    const list = [fresh({ todayCount: 100 }), fresh({ todayCount: 250, liveness: "down" })];
    expect(computeCapacity({ role: "product", market: "US", agents: list, workload: 10, now }).doneLast24h).toBe(350);
  });
  it("negatif / ondalık iş yükü güvenli", () => {
    expect(computeCapacity({ role: "stock", market: "US", agents: [], workload: -5, now }).workload).toBe(0);
    expect(computeCapacity({ role: "stock", market: "US", agents: [], workload: 1500.9, now }).workload).toBe(1500);
  });
});
