import { describe, expect, it } from "vitest";
import {
  decideSync,
  measureProblems,
  stillProblem,
  weatherFor,
  weatherFromCounts,
  type Snapshot,
  type SnapshotAgent,
} from "@/lib/kaptan/tasks-measure";
import { daysOpen } from "@/lib/kaptan/tasks-measure";
import { greetingFor, telegramSlotFor, whatsappPhase } from "@/lib/kaptan/day";

const NOW = new Date("2026-12-13T12:00:00Z");
const min = (m: number) => new Date(NOW.getTime() - m * 60_000);
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

function agent(over: Partial<SnapshotAgent> = {}): SnapshotAgent {
  return {
    id: "a1",
    name: "Stok-1",
    role: "stock",
    market: "US",
    status: "active",
    serverId: null,
    lastSeenAt: min(1),
    createdAt: day(5),
    totalCount: 100,
    liveness: "working",
    ...over,
  };
}

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return { now: NOW, agents: [], servers: [], capacities: [], manualOrders: [], ...over };
}

describe("measureProblems", () => {
  it("sağlıklı durumda sorun yok", () => {
    expect(measureProblems(snap({ agents: [agent()] }))).toEqual([]);
  });

  it("kapanan eklenti (son 7 günde görülmüş) → normal görev", () => {
    const [p, ...rest] = measureProblems(snap({ agents: [agent({ liveness: "down", lastSeenAt: day(2) })] }));
    expect(rest).toHaveLength(0);
    expect(p.dedupeKey).toBe("agent_down:a1");
    expect(p.kind).toBe("agent_down");
    expect(p.priority).toBe("normal");
    expect(p.title).toBe("Amazon tarayıcı · Stok-1 kapandı");
    expect(p.howTo).toMatch(/Başlat/);
  });

  it("eBay satış okuyucu görev metinleri Amazon yerine eBay yazar", () => {
    const e = (over: Partial<SnapshotAgent>) => agent({ role: "ebay_sales", ...over });
    const [down] = measureProblems(snap({ agents: [e({ liveness: "down", lastSeenAt: day(2) })] }));
    const [cap] = measureProblems(snap({ agents: [e({ liveness: "captcha" })] }));
    const [idle] = measureProblems(snap({ agents: [e({ totalCount: 0, createdAt: day(5) })] }));
    expect(down.title).toBe("eBay tarayıcı · Stok-1 kapandı");
    for (const p of [down, cap, idle]) {
      expect(p.howTo).not.toMatch(/amazon/i);
      expect(p.howTo).toMatch(/ebay/);
    }
    expect(down.howTo).toMatch(/ebay\.com/);
  });

  it("7 günden eski kapanış görev açmaz", () => {
    expect(measureProblems(snap({ agents: [agent({ liveness: "down", lastSeenAt: day(9) })] }))).toEqual([]);
  });

  it("hiç görülmemiş / devre dışı / geç eklenti görev açmaz", () => {
    const agents = [
      agent({ id: "n", liveness: "never", lastSeenAt: null }),
      agent({ id: "d", liveness: "disabled", status: "disabled" }),
      agent({ id: "l", liveness: "late" }),
    ];
    expect(measureProblems(snap({ agents }))).toEqual([]);
  });

  it("CAPTCHA → acil, elle geçilir (otomatik çözüm yok)", () => {
    const [p] = measureProblems(snap({ agents: [agent({ liveness: "captcha", status: "captcha" })] }));
    expect(p.kind).toBe("agent_captcha");
    expect(p.priority).toBe("urgent");
    expect(p.title).toBe("Stok-1 CAPTCHA'ya düştü — RDP ile bağlanıp elle geç");
    expect(p.howTo).toMatch(/ASLA otomatik çözmez/);
  });

  it("bağlı ama ürün göndermiyor: 60 dk'dan eski + totalCount 0", () => {
    const old = agent({ liveness: "working", totalCount: 0, createdAt: min(61) });
    const fresh = agent({ id: "f", liveness: "working", totalCount: 0, createdAt: min(30) });
    const working = agent({ id: "w", liveness: "working", totalCount: 5, createdAt: min(300) });
    const out = measureProblems(snap({ agents: [old, fresh, working] }));
    expect(out.map((p) => p.dedupeKey)).toEqual(["agent_idle:a1"]);
    expect(out[0].title).toBe("Yeni eklenti bağlı ama ürün göndermiyor: Stok-1");
  });

  it("sunucu çökmüş: ≥2 eklentinin hepsi down → tek acil görev, tekil agent_down bastırılır", () => {
    const agents = [agent({ id: "a1", serverId: "s1", liveness: "down" }), agent({ id: "a2", name: "Ürün-1", serverId: "s1", liveness: "down" })];
    const out = measureProblems(snap({ agents, servers: [{ id: "s1", name: "VDS-1", status: "active" }] }));
    expect(out).toHaveLength(1);
    expect(out[0].dedupeKey).toBe("server_down:s1");
    expect(out[0].priority).toBe("urgent");
    expect(out[0].title).toBe("VDS-1 çökmüş görünüyor — 2 eklentinin hepsi kapalı");
  });

  it("sunucuda biri çalışıyorsa ya da tek eklenti varsa sunucu çökmüş sayılmaz", () => {
    const servers = [{ id: "s1", name: "VDS-1", status: "active" }];
    const mixed = [agent({ id: "a1", serverId: "s1", liveness: "down" }), agent({ id: "a2", serverId: "s1", liveness: "working" })];
    expect(measureProblems(snap({ agents: mixed, servers })).map((p) => p.kind)).toEqual(["agent_down"]);
    const single = [agent({ id: "a1", serverId: "s1", liveness: "down" })];
    expect(measureProblems(snap({ agents: single, servers })).map((p) => p.kind)).toEqual(["agent_down"]);
  });

  it("kapatılmış sunucu ve devre dışı eklentiler sayıma girmez", () => {
    const agents = [agent({ id: "a1", serverId: "s1", liveness: "down" }), agent({ id: "a2", serverId: "s1", liveness: "down" })];
    const closed = measureProblems(snap({ agents, servers: [{ id: "s1", name: "VDS-1", status: "closed" }] }));
    expect(closed.some((p) => p.kind === "server_down")).toBe(false);
    const withDisabled = [agent({ id: "a1", serverId: "s1", liveness: "down" }), agent({ id: "a2", serverId: "s1", liveness: "disabled" })];
    const out = measureProblems(snap({ agents: withDisabled, servers: [{ id: "s1", name: "VDS-1", status: "active" }] }));
    expect(out.some((p) => p.kind === "server_down")).toBe(false);
  });

  it("kapasite yetersiz → 'N eklenti daha aç (hedef T)'", () => {
    const out = measureProblems(
      snap({
        capacities: [
          { role: "stock", market: "US", active: 2, total: 3, target: 5, enough: false },
          { role: "product", market: "UK", active: 3, total: 3, target: 3, enough: true },
        ],
      })
    );
    expect(out).toHaveLength(1);
    expect(out[0].dedupeKey).toBe("capacity:stock:US");
    expect(out[0].title).toBe("Stok kontrol (US): 3 eklenti daha aç (hedef 5)");
    expect(out[0].priority).toBe("normal");
  });

  it("kapasite açığı hedefe eşitken bile en az 1 eklenti ister", () => {
    const [p] = measureProblems(snap({ capacities: [{ role: "asin", market: "UK", active: 2, total: 2, target: 2, enough: false }] }));
    expect(p.title).toBe("ASIN toplayıcı (UK): 1 eklenti daha aç (hedef 2)");
  });

  it("24 saati geçen elle sipariş → acil, tek görev (sayı başlıkta)", () => {
    const manualOrders = [
      { id: "o1", createdAt: new Date(NOW.getTime() - 25 * 3_600_000) },
      { id: "o2", createdAt: new Date(NOW.getTime() - 48 * 3_600_000) },
      { id: "o3", createdAt: new Date(NOW.getTime() - 3 * 3_600_000) },
    ];
    const out = measureProblems(snap({ manualOrders }));
    expect(out).toHaveLength(1);
    expect(out[0].dedupeKey).toBe("order_overdue");
    expect(out[0].priority).toBe("urgent");
    expect(out[0].title).toBe("2 sipariş 24 saati geçti — hemen ver");
  });

  it("tam 24 saat henüz gecikme sayılmaz", () => {
    const manualOrders = [{ id: "o1", createdAt: new Date(NOW.getTime() - 24 * 3_600_000) }];
    expect(measureProblems(snap({ manualOrders }))).toEqual([]);
  });

  it("acil görevler listenin başında", () => {
    const out = measureProblems(
      snap({
        agents: [agent({ liveness: "down", lastSeenAt: day(1) })],
        manualOrders: [{ id: "o1", createdAt: new Date(NOW.getTime() - 30 * 3_600_000) }],
      })
    );
    expect(out.map((p) => p.priority)).toEqual(["urgent", "normal"]);
  });

  it("her howTo somut Türkçe adım içerir", () => {
    const out = measureProblems(
      snap({
        agents: [agent({ id: "x", liveness: "down", lastSeenAt: day(1) }), agent({ id: "y", liveness: "captcha" })],
        capacities: [{ role: "stock", market: "US", active: 0, total: 0, target: 2, enough: false }],
        manualOrders: [{ id: "o", createdAt: day(3) }],
      })
    );
    for (const p of out) expect(p.howTo.length).toBeGreaterThan(80);
  });
});

describe("decideSync", () => {
  const prob = (key: string, over: Record<string, unknown> = {}) => ({
    dedupeKey: key,
    kind: "agent_down" as const,
    title: `T ${key}`,
    howTo: "H",
    priority: "normal" as const,
    ...over,
  });
  const openTask = (id: string, key: string, over: Record<string, unknown> = {}) => ({
    id,
    dedupeKey: key,
    kind: "agent_down",
    title: `T ${key}`,
    howTo: "H",
    priority: "normal",
    ...over,
  });

  it("yeni sorun → açılır", () => {
    expect(decideSync([], [prob("k1")]).toOpen.map((p) => p.dedupeKey)).toEqual(["k1"]);
  });

  it("aynı anahtarın açık görevi varsa ikinci kez açılmaz (dedupe)", () => {
    const r = decideSync([openTask("t1", "k1")], [prob("k1")]);
    expect(r.toOpen).toEqual([]);
    expect(r.toResolve).toEqual([]);
    expect(r.toUpdate).toEqual([]);
  });

  it("sorun kalkınca görev kendiliğinden kapanır", () => {
    const r = decideSync([openTask("t1", "k1"), openTask("t2", "k2")], [prob("k2")]);
    expect(r.toResolve).toEqual(["t1"]);
  });

  it("aynı anahtarın kopya açık görevi kapatılır", () => {
    const r = decideSync([openTask("t1", "k1"), openTask("t2", "k1")], [prob("k1")]);
    expect(r.toResolve).toEqual(["t2"]);
    expect(r.toOpen).toEqual([]);
  });

  it("başlık / öncelik değişirse güncellenir", () => {
    const r = decideSync([openTask("t1", "k1")], [prob("k1", { title: "Yeni başlık", priority: "urgent" })]);
    expect(r.toUpdate).toEqual([{ id: "t1", title: "Yeni başlık", howTo: "H", priority: "urgent" }]);
  });

  it("elle (manual) görevlere dokunulmaz", () => {
    const r = decideSync([openTask("m1", "manual:abc", { kind: "manual" })], []);
    expect(r).toEqual({ toOpen: [], toResolve: [], toUpdate: [] });
  });
});

describe("stillProblem / yardımcılar", () => {
  it("stillProblem anahtara göre bulur, yoksa null", () => {
    const p = { dedupeKey: "k", kind: "capacity" as const, title: "t", howTo: "h", priority: "normal" as const };
    expect(stillProblem("k", [p])).toBe(p);
    expect(stillProblem("x", [p])).toBeNull();
  });

  it("daysOpen tam gün", () => {
    expect(daysOpen(new Date(NOW.getTime() - 3.5 * 86_400_000), NOW)).toBe(3);
    expect(daysOpen(NOW, NOW)).toBe(0);
  });

  it("durum başlığı: sakin / rüzgâr / fırtına", () => {
    expect(weatherFromCounts(0, 0)).toMatchObject({ key: "calm", title: "Sakin deniz", text: "Bugün her şey yolunda" });
    expect(weatherFromCounts(3, 0)).toMatchObject({ key: "windy", title: "Rüzgâr var", text: "3 iş var, hiçbiri acil değil. Sırayla gidelim." });
    expect(weatherFromCounts(3, 2)).toMatchObject({ key: "storm", title: "Fırtına", text: "2 acil iş var — önce onlar" });
    expect(weatherFor([{ priority: "normal" }, { priority: "urgent" }]).key).toBe("storm");
  });

  it("selamlama, WhatsApp evresi ve Telegram pencereleri", () => {
    expect(greetingFor(7)).toBe("İyi sabahlar");
    expect(greetingFor(14)).toBe("İyi günler");
    expect(greetingFor(20)).toBe("İyi akşamlar");
    expect(greetingFor(2)).toBe("İyi geceler");
    expect(whatsappPhase(16)).toBe("before");
    expect(whatsappPhase(17)).toBe("now");
    expect(whatsappPhase(18)).toBe("done");
    expect(telegramSlotFor(9)).toBe("morning");
    expect(telegramSlotFor(13)).toBeNull();
    expect(telegramSlotFor(19)).toBe("evening");
    expect(telegramSlotFor(22)).toBeNull();
  });
});
