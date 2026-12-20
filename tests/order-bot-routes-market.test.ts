import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  claimNextBotOrder: vi.fn(),
  chargeBotOrder: vi.fn(),
  markBotOrderFailed: vi.fn(),
  botScanCandidates: vi.fn(),
  huntTasksForBot: vi.fn(),
  recordBotHeartbeat: vi.fn(),
  orderFindUnique: vi.fn(),
}));

vi.mock("@/lib/extension-auth", () => ({ authenticateOrderBot: vi.fn(async () => "admin1") }));
vi.mock("@/lib/order-bot/service", () => ({
  claimNextBotOrder: m.claimNextBotOrder,
  chargeBotOrder: m.chargeBotOrder,
  markBotOrderFailed: m.markBotOrderFailed,
  markBotOrderPlaced: vi.fn(),
  recordBotTracking: vi.fn(),
  botScanCandidates: m.botScanCandidates,
}));
vi.mock("@/lib/order-bot/lost-hunt", () => ({ huntTasksForBot: m.huntTasksForBot, recordHuntResult: vi.fn() }));
vi.mock("@/lib/ops/settings", () => ({ recordBotHeartbeat: m.recordBotHeartbeat }));
vi.mock("@/lib/prisma", () => ({ prisma: { order: { findUnique: m.orderFindUnique, findFirst: vi.fn() } } }));
vi.mock("@/lib/delivery-photo/service", () => ({ recordPhotoMiss: vi.fn(), saveDeliveryPhoto: vi.fn(), photoTasksForBot: vi.fn(async () => []) }));
vi.mock("@/lib/extension/scan-match", () => ({ matchScan: vi.fn(() => ({ links: [], ambiguous: [], trackingTasks: [] })) }));

import { POST as claim } from "@/app/api/order-bot/claim/route";
import { POST as heartbeat } from "@/app/api/order-bot/heartbeat/route";
import { GET as hunt } from "@/app/api/order-bot/hunt/route";
import { POST as scan } from "@/app/api/order-bot/scan/route";
import { POST as orderAction } from "@/app/api/order-bot/orders/[id]/route";

const post = (body: unknown) => new NextRequest("http://x/api", { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const params = { params: Promise.resolve({ id: "o1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  m.claimNextBotOrder.mockResolvedValue(null);
  m.recordBotHeartbeat.mockResolvedValue(undefined);
  m.huntTasksForBot.mockResolvedValue([]);
  m.botScanCandidates.mockResolvedValue([]);
});

describe("ülke seçilmemiş bot → 400, hiçbir şey yapılmaz", () => {
  it("claim: ülke yok", async () => {
    const r = await claim(post({}));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("ülkesi seçilmemiş");
    expect(m.claimNextBotOrder).not.toHaveBeenCalled();
    expect(m.recordBotHeartbeat).not.toHaveBeenCalled();
  });
  it("claim: gövde bile yok / US dışı ülke", async () => {
    expect((await claim(post(undefined))).status).toBe(400);
    expect((await claim(post({ market: "DE" }))).status).toBe(400);
  });
  it("claim: UK → UK botu için kapar, nabız UK'ya yazılır", async () => {
    const r = await claim(post({ market: "UK" }));
    expect(r.status).toBe(200);
    expect(m.claimNextBotOrder).toHaveBeenCalledWith("UK");
    expect(m.recordBotHeartbeat.mock.calls[0][0]).toBe("UK");
  });
  it("heartbeat: ülke yok → 400; var → ülkeye yazılır", async () => {
    expect((await heartbeat(post({ busy: false }))).status).toBe(400);
    expect(m.recordBotHeartbeat).not.toHaveBeenCalled();
    expect((await heartbeat(post({ market: "US", version: "1.3.0", busy: true }))).status).toBe(200);
    expect(m.recordBotHeartbeat).toHaveBeenCalledWith("US", "1.3.0", true);
  });
  it("hunt: ülke yok → 400 (US'ye düşmez)", async () => {
    expect((await hunt(new NextRequest("http://x/api/order-bot/hunt"))).status).toBe(400);
    expect(m.huntTasksForBot).not.toHaveBeenCalled();
    expect((await hunt(new NextRequest("http://x/api/order-bot/hunt?market=UK"))).status).toBe(200);
    expect(m.huntTasksForBot).toHaveBeenCalledWith("UK");
  });
  it("scan: ülke yok → 400 (varsayılan US yok)", async () => {
    expect((await scan(post({ orders: [] }))).status).toBe(400);
    expect(m.botScanCandidates).not.toHaveBeenCalled();
    expect((await scan(post({ orders: [], market: "UK" }))).status).toBe(200);
    expect(m.botScanCandidates).toHaveBeenCalledWith("UK");
  });
  it("orders/[id]: ülke yok → 400", async () => {
    const r = await orderAction(post({ action: "charge", totalLocal: 10 }), params);
    expect(r.status).toBe(400);
    expect(m.chargeBotOrder).not.toHaveBeenCalled();
  });
});

describe("orders/[id] — siparişin ülkesi ≠ botun ülkesi → 409, hiçbir yazma yok", () => {
  it("UK siparişine US botu charge deneyince para çekilmez", async () => {
    m.orderFindUnique.mockResolvedValue({ botMarket: "UK" });
    const r = await orderAction(post({ action: "charge", totalLocal: 10, market: "US" }), params);
    expect(r.status).toBe(409);
    expect(m.chargeBotOrder).not.toHaveBeenCalled();
  });
  it("failed / placed / tracking da aynı kilit", async () => {
    m.orderFindUnique.mockResolvedValue({ botMarket: "US" });
    const r = await orderAction(post({ action: "failed", error: "x", certain: true, market: "UK" }), params);
    expect(r.status).toBe(409);
    expect(m.markBotOrderFailed).not.toHaveBeenCalled();
  });
  it("eski kayıt (botMarket null) yalnız US sayılır", async () => {
    m.orderFindUnique.mockResolvedValue({ botMarket: null });
    m.chargeBotOrder.mockResolvedValue({ allow: true, chargeUsd: 1, absorbedUsd: 0, rule: "r" });
    expect((await orderAction(post({ action: "charge", totalLocal: 10, market: "UK" }), params)).status).toBe(409);
    expect((await orderAction(post({ action: "charge", totalLocal: 10, market: "US" }), params)).status).toBe(200);
    expect(m.chargeBotOrder).toHaveBeenCalledTimes(1);
  });
  it("aynı ülke → işlem yürür", async () => {
    m.orderFindUnique.mockResolvedValue({ botMarket: "UK" });
    m.markBotOrderFailed.mockResolvedValue(true);
    const r = await orderAction(post({ action: "failed", error: "x", certain: true, market: "UK" }), params);
    expect(r.status).toBe(200);
  });
  it("sipariş yok → 404", async () => {
    m.orderFindUnique.mockResolvedValue(null);
    expect((await orderAction(post({ action: "failed", error: "x", certain: true, market: "UK" }), params)).status).toBe(404);
  });
});
