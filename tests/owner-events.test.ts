import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  leadUpdateMany: vi.fn(),
  callLogCreate: vi.fn(),
  callLogCount: vi.fn(),
  userFindUnique: vi.fn(),
  userFindMany: vi.fn(),
  userUpdate: vi.fn(),
  userUpdateMany: vi.fn(),
  txCreate: vi.fn(),
  isAdmin: true,
}));

vi.mock("@/lib/prisma", () => {
  const tx = {
    salesLead: { updateMany: mocks.leadUpdateMany },
    salesCallLog: { create: mocks.callLogCreate },
    user: { update: mocks.userUpdate, updateMany: mocks.userUpdateMany, findUnique: mocks.userFindUnique },
    creditTransaction: { create: mocks.txCreate },
  };
  return {
    prisma: {
      salesLead: { findFirst: mocks.leadFindFirst, updateMany: mocks.leadUpdateMany },
      salesCallLog: { count: mocks.callLogCount, create: mocks.callLogCreate },
      user: { findUnique: mocks.userFindUnique, findMany: mocks.userFindMany, update: mocks.userUpdate, updateMany: mocks.userUpdateMany },
      $transaction: async (cb: (t: typeof tx) => unknown) => cb(tx),
    },
  };
});
vi.mock("@/lib/ops/settings", () => ({ getOps: vi.fn(async (_k: string, fb: unknown) => fb), setOps: vi.fn() }));
// next-auth vitest'te çözülmez: requireAdmin geçişli (admin rolü)
vi.mock("@/lib/api-helpers", () => ({
  requireAdmin: (handler: (req: Request, ctx: { userId: string }) => unknown) => async (req: Request) => handler(req, { userId: "admin" }),
}));

import { reportOutcome, SalesError } from "@/lib/kaptan/sales";
import { balanceChangeText, saleOwnerText } from "@/lib/ops/owner-events";
import { POST as creditPost } from "@/app/api/admin/credit/route";

const fetchMock = vi.fn();
const NOW = new Date("2026-12-15T12:00:00Z");

function sent(): { chat: string; url: string; text: string }[] {
  return fetchMock.mock.calls.map((c) => ({
    chat: JSON.parse(String(c[1].body)).chat_id as string,
    url: String(c[0]),
    text: JSON.parse(String(c[1].body)).text as string,
  }));
}

beforeEach(() => {
  process.env.TELEGRAM_OPS_BOT_TOKEN = "OPSTOKEN";
  process.env.TELEGRAM_BOT_TOKEN = "CUSTTOKEN";
  process.env.TELEGRAM_OWNER_CHAT_ID = "9000001";
  delete process.env.ADMIN_EMAIL;
  Object.values(mocks).forEach((m) => typeof m === "function" && "mockReset" in m && m.mockReset());
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
  // Kaptan (operator) sohbeti VAR — satış mesajı ona GİTMEMELİ
  mocks.userFindMany.mockResolvedValue([{ telegramChatId: "7000001" }]);
  mocks.leadUpdateMany.mockResolvedValue({ count: 1 });
  mocks.callLogCreate.mockResolvedValue({});
  mocks.callLogCount.mockResolvedValue(3);
  mocks.userUpdateMany.mockResolvedValue({ count: 1 });
  mocks.userUpdate.mockResolvedValue({});
  mocks.txCreate.mockResolvedValue({});
  mocks.userFindUnique.mockResolvedValue({ email: "kaptan@example.com", creditBalanceUsd: 25 });
});

const claimedLead = {
  id: "l1",
  status: "claimed",
  round: 1,
  market: "ebay",
  name: "Ayşe Yılmaz",
  phone: "+905551112233",
  email: "ayse@example.com",
};

describe("yeni satış → yalnız sahibe", () => {
  it("claimed → sold geçişinde bir kez, telefon + e-posta ile, ekip botundan, yalnız sahip sohbetine gider", async () => {
    mocks.leadFindFirst.mockResolvedValue(claimedLead);
    await reportOutcome("k1", "l1", { outcome: "sold" }, NOW);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [m] = sent();
    expect(m.url).toContain("/botOPSTOKEN/");
    expect(m.chat).toBe("9000001");
    expect(m.chat).not.toBe("7000001");
    expect(m.text).toContain("💰 Yeni satış! Ayşe Yılmaz");
    expect(m.text).toContain("📞 +905551112233");
    expect(m.text).toContain("✉️ ayse@example.com");
    expect(m.text).toContain("pazar: eBay");
    expect(m.text).toContain("satan: kaptan@example.com");
    expect(m.text).toContain("bugün toplam: 3");
  });

  it("satış dışı sonuçlar (randevu, açmadı) bildirim yollamaz", async () => {
    mocks.leadFindFirst.mockResolvedValue(claimedLead);
    await reportOutcome("k1", "l1", { outcome: "no_answer" }, NOW);
    await reportOutcome("k1", "l1", { outcome: "call_back" }, NOW);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zaten satılmış kayıt tekrar kaydedilirse tekrar gitmez", async () => {
    mocks.leadFindFirst.mockResolvedValue({ ...claimedLead, status: "sold" });
    await expect(reportOutcome("k1", "l1", { outcome: "sold" }, NOW)).rejects.toBeInstanceOf(SalesError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("yarışta durum değişmişse (güncelleme 0 satır) bildirim gitmez", async () => {
    mocks.leadFindFirst.mockResolvedValue(claimedLead);
    mocks.leadUpdateMany.mockResolvedValue({ count: 0 });
    await expect(reportOutcome("k1", "l1", { outcome: "sold" }, NOW)).rejects.toBeInstanceOf(SalesError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("metin alanları tek satıra indirilir", () => {
    const t = saleOwnerText({ name: "A\nB", phone: null, email: null, marketLabel: "eBay", sellerEmail: null, soldToday: 1 });
    expect(t).not.toContain("\n");
    expect(t).toContain("📞 -");
  });
});

describe("bakiye yükleme → yalnız sahibe", () => {
  function post(body: unknown) {
    return creditPost(
      new Request("http://localhost/api/admin/credit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never,
      { params: Promise.resolve({}) } as never
    ) as Promise<Response>;
  }

  it("yükleme: '💳 Bakiye yüklendi' ekip botundan yalnız sahip sohbetine", async () => {
    const res = await post({ email: "musteri@example.com", amountUsd: 20 });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [m] = sent();
    expect(m.url).toContain("/botOPSTOKEN/");
    expect(m.chat).toBe("9000001");
    expect(m.text).toBe("💳 Bakiye yüklendi: musteri@example.com · +$20.00 · yeni bakiye $25.00");
  });

  it("negatif düzeltme: '➖ Bakiye düşüldü'", async () => {
    await post({ email: "musteri@example.com", amountUsd: -5 });
    expect(sent()[0].text).toBe("➖ Bakiye düşüldü: musteri@example.com · -$5.00 · yeni bakiye $25.00");
  });

  it("metin yardımcısı", () => {
    expect(balanceChangeText("a@b.com", 7.5, 12)).toBe("💳 Bakiye yüklendi: a@b.com · +$7.50 · yeni bakiye $12.00");
  });
});
