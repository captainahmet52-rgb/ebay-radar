import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  agentDailyRate,
  BACKLOG_CLEAR_DAYS,
  computeCapacity,
  DEFAULT_PER_AGENT_DAILY,
  estimateSpeed,
  MAX_PER_AGENT_DAILY,
  THEORETICAL_DAILY,
  type AgentSample,
} from "@/lib/kaptan/capacity";
import { HeartbeatBody } from "@/lib/scanner/heartbeat-body";
import { backlogAdvice, capacityBanner, missingByRole, stockAdvice, throttledPlaces, type AdviceCapacity } from "@/lib/kaptan/capacity-advice";

// 12:00 UTC → günün yarısı geçti
const now = new Date("2026-12-13T12:00:00.000Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;

const fresh = (over: Partial<AgentSample> = {}): AgentSample => ({
  liveness: "working",
  todayCount: 0,
  totalCount: 0,
  createdAt: new Date(now.getTime() - 3 * DAY),
  ...over,
});
const young = (over: Partial<AgentSample> = {}) => fresh({ createdAt: new Date(now.getTime() - HOUR), ...over });

describe("agentDailyRate", () => {
  it("bugünün 6+ saati geçtiyse: bugünkü iş / günün geçen kısmı", () => {
    expect(agentDailyRate(fresh({ todayCount: 600, totalCount: 5000 }), now)).toBe(1200);
  });
  it("6 saatten genç eklenti ölçülmez", () => {
    expect(agentDailyRate(young({ todayCount: 600, totalCount: 600 }), now)).toBeNull();
    expect(agentDailyRate(fresh({ createdAt: new Date(now.getTime() - 5 * HOUR), todayCount: 50, totalCount: 50 }), now)).toBeNull();
  });
  it("5'ten az iş yapmış eklenti ölçülmez", () => {
    expect(agentDailyRate(fresh({ todayCount: 4, totalCount: 4 }), now)).toBeNull();
  });
  it("bugün az iş var ama ömür boyu yeterli: ömür boyu toplam / yaş", () => {
    // 3 gün, toplam 30 → günde 10
    expect(agentDailyRate(fresh({ todayCount: 2, totalCount: 30 }), now)).toBe(10);
  });
  it("gün başında (ilk 6 saat) ömür boyu hıza bakar", () => {
    const early = new Date("2026-12-13T03:00:00.000Z");
    const a = fresh({ createdAt: new Date(early.getTime() - 2 * DAY), todayCount: 40, totalCount: 400 });
    expect(agentDailyRate(a, early)).toBe(200);
  });
});

describe("estimateSpeed", () => {
  it("ölçüm yoksa rolün kuramsal hızı ve measured=false", () => {
    const e = estimateSpeed("stock", [], now);
    expect(e).toEqual({ perAgentDaily: DEFAULT_PER_AGENT_DAILY, measuredPerAgentDaily: null, measured: false });
    expect(estimateSpeed("asin", [young({ todayCount: 600 })], now).perAgentDaily).toBe(THEORETICAL_DAILY.asin);
  });
  it("kapalı eklentiler ölçüme girmez", () => {
    const list = [fresh({ todayCount: 900, liveness: "down" }), fresh({ todayCount: 900, liveness: "disabled" })];
    expect(estimateSpeed("stock", list, now).measured).toBe(false);
  });
  it("açık eklentilerin ortalamasını alır (düşük hız da gerçek sayılır)", () => {
    // oranlar: 18 ve 10 → ortalama 14
    const e = estimateSpeed("asin", [fresh({ todayCount: 9, totalCount: 100 }), fresh({ todayCount: 5, totalCount: 100 })], now);
    expect(e.measured).toBe(true);
    expect(e.measuredPerAgentDaily).toBe(14); // (18 + 10) / 2
  });
  it("üst sınıra kırpılır", () => {
    expect(estimateSpeed("stock", [fresh({ todayCount: 5000 })], now).perAgentDaily).toBe(MAX_PER_AGENT_DAILY);
  });
});

describe("computeCapacity", () => {
  const agents = (n: number, over: Partial<AgentSample> = {}) => Array.from({ length: n }, () => fresh(over));

  it("stok: hedef = ceil(iş yükü / günlük hız)", () => {
    const c = computeCapacity({ role: "stock", market: "US", agents: agents(2), workload: 3001, now });
    expect(c.perAgentDaily).toBe(1500);
    expect(c.measured).toBe(false);
    expect(c.target).toBe(3);
    expect(c.active).toBe(2);
    expect(c.enough).toBe(false);
  });
  it("stok: tam bölünürse yuvarlama artmaz", () => {
    const c = computeCapacity({ role: "stock", market: "US", agents: agents(2), workload: 3000, now });
    expect(c.target).toBe(2);
    expect(c.enough).toBe(true);
    expect(c.slow).toBe(false);
  });
  it("stok: ölçülen hız düşükse hedef büyür ve slow olur", () => {
    // her biri günde 600 → 2 eklenti 1200 bakar, 3000 ürün var
    const c = computeCapacity({ role: "stock", market: "US", agents: agents(2, { todayCount: 300 }), workload: 3000, now });
    expect(c.measured).toBe(true);
    expect(c.measuredPerAgentDaily).toBe(600);
    expect(c.target).toBe(5);
    expect(c.enough).toBe(false);
    expect(c.slow).toBe(true);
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
    expect(c.backlogDays).toBe(0);
  });
  it("dinlenen eklenti açık sayılır, kapalı/durdurulan sayılmaz", () => {
    const list = ["working", "late", "resting", "down", "disabled", "captcha"].map((l) => fresh({ liveness: l as AgentSample["liveness"] }));
    const c = computeCapacity({ role: "stock", market: "US", agents: list, workload: 100, now });
    expect(c.active).toBe(3);
    expect(c.total).toBe(6);
  });
  it("ASIN: ölçülmemişse kuramsal hızla kuyruk 2 günde bitecek kadar eklenti ister", () => {
    const c = computeCapacity({ role: "asin", market: "US", agents: agents(1, { todayCount: 0, totalCount: 0 }), workload: 332, now });
    expect(c.measured).toBe(false);
    expect(c.perAgentDaily).toBe(THEORETICAL_DAILY.asin);
    expect(c.target).toBe(Math.ceil(332 / (THEORETICAL_DAILY.asin * BACKLOG_CLEAR_DAYS)));
    expect(c.backlog).toBe(332);
    expect(c.slow).toBe(false); // ölçüm yokken slow denmez
  });
  it("ASIN: gerçek hız 9/gün ise kuyruk ~37 günde biter, eklenti açığı büyür (332 kelime örneği)", () => {
    const c = computeCapacity({ role: "asin", market: "US", agents: agents(2, { todayCount: 5, totalCount: 27 }), workload: 332, now });
    // bugün 5 kelime / 0,5 gün = 10/gün; her biri 10 → toplam 20/gün
    expect(c.measuredPerAgentDaily).toBe(10);
    expect(c.backlogDays).toBe(16.6);
    expect(c.target).toBe(17); // ceil(332 / (10 * 2))
    expect(c.slow).toBe(true);
    expect(c.enough).toBe(false);
  });
  it("ASIN: tek eklenti günde 10 kelime → 332 kelime ~33 günde biter", () => {
    const c = computeCapacity({ role: "asin", market: "US", agents: [fresh({ todayCount: 5, totalCount: 27 })], workload: 332, now });
    expect(c.backlogDays).toBe(33.2);
  });
  it("kuyruk yetişirse enough ve slow değil", () => {
    // 2 eklenti × 1200/gün, kuyruk 4000 → 1,7 gün
    const c = computeCapacity({ role: "product", market: "US", agents: agents(2, { todayCount: 600 }), workload: 4500, backlog: 4000, now });
    expect(c.backlogDays).toBe(1.7);
    expect(c.target).toBe(2);
    expect(c.enough).toBe(true);
    expect(c.slow).toBe(false);
  });
  it("kuyruk var ama çalışan eklenti yok: backlogDays null, hedef en az 1", () => {
    const c = computeCapacity({ role: "asin", market: "UK", agents: [], workload: 40, now });
    expect(c.backlogDays).toBeNull();
    expect(c.target).toBeGreaterThanOrEqual(1);
    expect(c.enough).toBe(false);
  });
  it("kuyruk yoksa ASIN hedefi 0", () => {
    expect(computeCapacity({ role: "asin", market: "US", agents: agents(0), workload: 0, now }).target).toBe(0);
  });
  it("kısılan açık eklentileri sayar (kapalı olan sayılmaz)", () => {
    const list = [fresh({ throttled: true }), fresh({ throttled: true, liveness: "down" }), fresh()];
    expect(computeCapacity({ role: "stock", market: "US", agents: list, workload: 10, now }).throttled).toBe(1);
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

describe("HeartbeatBody (throttled)", () => {
  it("throttled boolean kabul edilir, eski eklenti (yok) de geçer", () => {
    expect(HeartbeatBody.safeParse({ version: "1.0.2", throttled: true }).success).toBe(true);
    expect(HeartbeatBody.safeParse({ version: "1.0.1" }).success).toBe(true);
    expect(HeartbeatBody.safeParse({ version: "1.0.2", throttled: null }).success).toBe(true);
  });
  it("throttled boolean olmayan değer reddedilir", () => {
    expect(HeartbeatBody.safeParse({ throttled: "evet" }).success).toBe(false);
  });
});

describe("uyarı metinleri", () => {
  const cap = (over: Partial<AdviceCapacity> = {}): AdviceCapacity => ({ role: "asin", market: "US", active: 2, target: 5, enough: false, backlog: 332, backlogDays: 37, ...over });
  it("kuyruk uyarısı: kelime sayısı, gün ve eksik eklenti", () => {
    expect(backlogAdvice(cap())).toBe("Kuyrukta 332 kelime var (Amazon US) — bu hızla ~37 günde biter. 3 ASIN toplayıcı daha ekle.");
  });
  it("kuyruk 2 günde bitiyorsa uyarı yok; çalışan yoksa ayrı cümle", () => {
    expect(backlogAdvice(cap({ backlogDays: 1.5, active: 5, enough: true }))).toBeNull();
    expect(backlogAdvice(cap({ active: 0, backlogDays: null }))).toContain("çalışan ASIN toplayıcı yok");
  });
  it("stok uyarısı yalnız slow iken", () => {
    expect(stockAdvice(cap({ role: "stock", slow: false }))).toBeNull();
    expect(stockAdvice(cap({ role: "stock", slow: true, active: 1, target: 3, perAgentDaily: 600, workload: 2000 }))).toContain("2 stok kontrol daha ekle");
  });
  it("şerit: eksik → amber metin, throttled → uyarı, değilse yeşil", () => {
    const list = [cap(), cap({ role: "stock", active: 0, target: 1 })];
    expect(missingByRole(list)).toEqual([{ role: "asin", count: 3 }, { role: "stock", count: 1 }]);
    expect(capacityBanner(list)).toEqual({ tone: "missing", text: "Eklenti eksik: 3 ASIN toplayıcı, 1 stok kontrol ekle" });
    expect(capacityBanner([cap({ active: 5, enough: true, throttled: 1 })]).tone).toBe("throttled");
    expect(capacityBanner([cap({ active: 5, enough: true })])).toEqual({ tone: "ok", text: "Sistem güvenli ✓ — eklentiler yetiyor" });
  });
  it("kısılan sunucu adları tekrarsız; kapalı eklenti sayılmaz", () => {
    const agents = [
      { name: "A1", serverId: "s1", throttled: true, liveness: "working" },
      { name: "A2", serverId: "s1", throttled: true, liveness: "late" },
      { name: "A3", serverId: "s2", throttled: true, liveness: "down" },
      { name: "A4", serverId: null, throttled: true, liveness: "working" },
    ];
    expect(throttledPlaces(agents, { s1: "VDS1", s2: "VDS2" })).toEqual(["VDS1", "A4"]);
  });
});
