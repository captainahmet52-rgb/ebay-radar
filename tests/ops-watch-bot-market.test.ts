import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  keysRead: [] as string[],
  userCount: vi.fn(),
  orderCount: vi.fn(),
  notifyOwner: vi.fn(),
  notifyOperators: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { count: m.userCount },
    order: { count: m.orderCount },
    opsSetting: {
      findUnique: async ({ where: { key } }: { where: { key: string } }) => {
        m.keysRead.push(key);
        return key in m.store ? { value: m.store[key] } : null;
      },
      upsert: async ({ where: { key }, create }: { where: { key: string }; create: { value: unknown } }) => {
        m.store[key] = create.value;
      },
    },
  },
}));
vi.mock("@/lib/ops/notify", () => ({ notifyOwner: m.notifyOwner, notifyOperators: m.notifyOperators }));
vi.mock("@/lib/kaptan/orders", () => ({ kaptanCounts: vi.fn(), absorbedThisMonth: vi.fn() }));
vi.mock("@/lib/order-bot/late-charge", () => ({ chargeLate: vi.fn() }));
vi.mock("@/lib/scanner/agents", () => ({ scannerSummary: vi.fn(), listAgents: vi.fn() }));

import { botSummaryLines, checkBot } from "@/lib/ops/watch";
import { getBotHeartbeats, recordBotHeartbeat } from "@/lib/ops/settings";

const NOW = new Date("2026-12-20T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
let work: { US: number; UK: number };

beforeEach(() => {
  vi.clearAllMocks();
  m.store = {};
  m.keysRead = [];
  work = { US: 0, UK: 0 };
  m.userCount.mockResolvedValue(1);
  m.orderCount.mockImplementation(async ({ where }: { where: unknown }) => (JSON.stringify(where).includes('"UK"') ? work.UK : work.US));
  m.notifyOwner.mockResolvedValue(undefined);
  m.notifyOperators.mockResolvedValue(undefined);
});

const texts = () => m.notifyOwner.mock.calls.map((c) => c[1] as string);

describe("nabız ülke başına", () => {
  it("kayıt 'bot.heartbeat.<ülke>' anahtarına yazılır, eski anahtara dokunulmaz", async () => {
    await recordBotHeartbeat("UK", "1.3.0", true);
    expect(Object.keys(m.store)).toEqual(["bot.heartbeat.UK"]);
    const hb = await getBotHeartbeats();
    expect(hb.UK).toMatchObject({ version: "1.3.0", busy: true });
    expect(hb.US).toBeNull();
    expect(m.keysRead).not.toContain("bot.heartbeat");
  });
});

describe("checkBot — ülke başına uyarı", () => {
  it("UK botu hiç kurulmamış ve UK işi yok → sessiz (spam yok)", async () => {
    m.store["bot.heartbeat.US"] = { at: ago(1), version: "1.3.0", busy: false };
    await checkBot(NOW);
    expect(m.notifyOwner).not.toHaveBeenCalled();
  });
  it("UK siparişi var ama UK botu hiç yok → 'UK siparişi bekliyor, UK botu kapalı', US'ye uyarı yok", async () => {
    m.store["bot.heartbeat.US"] = { at: ago(1), version: "1.3.0", busy: false };
    work.UK = 2;
    await checkBot(NOW);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain("UK siparişi bekliyor, UK botu kapalı");
    expect(m.notifyOwner.mock.calls[0][2]).toMatchObject({ dedupeKey: "bot.down.UK" });
    expect(m.notifyOperators.mock.calls[0][1]).toMatchObject({ dedupeKey: "bot.down.UK" });
  });
  it("US botu 20 dk sessiz → US uyarısı (kendi dedupeKey'iyle)", async () => {
    m.store["bot.heartbeat.US"] = { at: ago(20), version: "1.3.0", busy: false };
    await checkBot(NOW);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain("US");
    expect(texts()[0]).toContain("20 dk");
    expect(m.notifyOwner.mock.calls[0][2]).toMatchObject({ dedupeKey: "bot.down.US" });
  });
  it("UK botu daha önce bağlanmış, şimdi sessiz, iş olmasa bile uyarır", async () => {
    m.store["bot.heartbeat.US"] = { at: ago(1), version: "1.3.0", busy: false };
    m.store["bot.heartbeat.UK"] = { at: ago(60), version: "1.3.0", busy: false };
    await checkBot(NOW);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain("UK");
  });
  it("US botu hiç bağlanmamış ama US işi var → uyarı", async () => {
    work.US = 1;
    await checkBot(NOW);
    expect(texts().some((t) => t.includes("US siparişi bekliyor, US botu kapalı"))).toBe(true);
  });
  it("ikisi de taze → sessiz; bot kullanan müşteri yoksa ve iş yoksa sessiz", async () => {
    m.store["bot.heartbeat.US"] = { at: ago(2), version: "1.3.0", busy: false };
    m.store["bot.heartbeat.UK"] = { at: ago(3), version: "1.3.0", busy: true };
    await checkBot(NOW);
    expect(m.notifyOwner).not.toHaveBeenCalled();
    m.store["bot.heartbeat.UK"] = { at: ago(300), version: "1.3.0", busy: false };
    m.userCount.mockResolvedValue(0);
    await checkBot(NOW);
    expect(m.notifyOwner).not.toHaveBeenCalled();
  });
});

describe("günlük özet", () => {
  it("US ve UK ayrı satırlarda", () => {
    const lines = botSummaryLines({ US: { at: ago(1), version: null, busy: false }, UK: null }, NOW);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("US");
    expect(lines[0]).toContain("✅");
    expect(lines[1]).toContain("UK");
    expect(lines[1]).not.toContain("✅");
  });
});
