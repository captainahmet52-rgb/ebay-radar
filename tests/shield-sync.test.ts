import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getStd: vi.fn(),
  update: vi.fn(),
  findUnique: vi.fn(),
  caseCount: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { update: m.update, findUnique: m.findUnique },
    ebayCase: { count: m.caseCount },
  },
}));
vi.mock("@/lib/ebay/analytics", () => ({ getSellerStandardsProfile: m.getStd }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: m.notify }));

import { refreshShield } from "@/lib/listing-health/shield-sync";

const acc = (mode: string) => ({ id: "a1", userId: "u1", ebayUserId: "store1", marketplace: "EBAY_US", shieldMode: mode });
const std = (defect: number, count: number, level = "ABOVE_STANDARD") => ({
  ok: true,
  data: { level, metrics: { defectRatePct: defect, defectCount: count, casesRatePct: 0, casesCount: 0, lateShipmentRatePct: 0, trackingRatePct: 99 } },
});

beforeEach(() => {
  vi.clearAllMocks();
  m.findUnique.mockResolvedValue({ casesSyncedAt: null });
  m.notify.mockResolvedValue(true);
});

describe("refreshShield", () => {
  it("mod değişince DB'yi yazar ve TEK Telegram mesajı gönderir", async () => {
    m.getStd.mockResolvedValue(std(3, 20));
    const r = await refreshShield(acc("normal"));
    expect(r.decision?.mode).toBe("paused");
    expect(r.changed).toBe(true);
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ shieldMode: "paused", sellerLevel: "ABOVE_STANDARD" }) })
    );
    expect(m.notify).toHaveBeenCalledTimes(1);
    expect(m.notify.mock.calls[0][0]).toBe("u1");
  });

  it("mod aynı kalırsa tekrar mesaj GÖNDERMEZ (günlük tekrar yok)", async () => {
    m.getStd.mockResolvedValue(std(3, 20));
    const r = await refreshShield(acc("paused"));
    expect(r.changed).toBe(false);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("normale dönünce bir kez haber verir", async () => {
    m.getStd.mockResolvedValue(std(0.1, 1));
    const r = await refreshShield(acc("paused"));
    expect(r.decision?.mode).toBe("normal");
    expect(m.notify).toHaveBeenCalledTimes(1);
  });

  it("eBay hatasında eski modu bozmaz (DB'ye yazmaz)", async () => {
    m.getStd.mockResolvedValue({ ok: false, data: null, error: "HTTP 500" });
    const r = await refreshShield(acc("careful"));
    expect(r.ok).toBe(false);
    expect(m.update).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("izin yoksa scopeMissing bildirir", async () => {
    m.getStd.mockResolvedValue({ ok: false, data: null, error: "HTTP 403", scopeMissing: true });
    expect((await refreshShield(acc("normal"))).scopeMissing).toBe(true);
  });

  it("Telegram hatası akışı bozmaz", async () => {
    m.getStd.mockResolvedValue(std(3, 20));
    m.notify.mockRejectedValue(new Error("tg down"));
    await expect(refreshShield(acc("normal"))).resolves.toMatchObject({ ok: true });
  });
});
