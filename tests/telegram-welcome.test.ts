import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  session: { user: { id: "u1" } } as { user?: { id: string } } | null,
  users: [] as { id: string; role: string; telegramChatId: string | null }[],
  ebay: [] as { userId: string; paidUntil: Date | null }[],
  amazon: [] as { userId: string; paidUntil: Date | null }[],
  shopify: [] as { userId: string; paidUntil: Date | null }[],
  etsy: [] as { userId: string; status: string; paymentStatus: string; planExpiresAt: Date | null }[],
  wheres: [] as unknown[],
}));

vi.mock("@/lib/auth", () => ({ auth: async () => db.session }));
vi.mock("@/lib/prisma", () => {
  const list = (key: "ebay" | "amazon" | "shopify" | "etsy") => ({
    findMany: async ({ where }: { where: { userId: string } }) => {
      db.wheres.push(where);
      return db[key].filter((r) => r.userId === where.userId);
    },
  });
  return {
    prisma: {
      user: { findUnique: async ({ where }: { where: { id: string } }) => db.users.find((u) => u.id === where.id) ?? null },
      ebayAccount: list("ebay"),
      amazonAccount: list("amazon"),
      shopifyAccount: list("shopify"),
      etsyStore: list("etsy"),
    },
  };
});

import { GET } from "@/app/api/user/telegram-welcome/route";
import {
  evaluateWelcome,
  isWelcomePathAllowed,
  msUntilRenewal,
  shouldShowWelcome,
  WELCOME_RENEW_MARGIN_MS,
  type WelcomeInput,
} from "@/lib/telegram-welcome";

const NOW = new Date("2026-12-21T10:00:00Z");
const FUTURE = new Date("2027-01-20T10:00:00Z");
const FUTURE2 = new Date("2027-02-20T10:00:00Z");
const PAST = new Date("2026-12-01T10:00:00Z");

function input(over: Partial<WelcomeInput> = {}): WelcomeInput {
  return { now: NOW, userId: "u1", role: "user", telegramChatId: null, botReady: true, ebay: [], amazon: [], shopify: [], etsy: [], ...over };
}
const etsyPaid = { status: "active", paymentStatus: "paid", planExpiresAt: FUTURE };

describe("evaluateWelcome: paket satın alındı mı", () => {
  it("eBay ücretli paket (paidUntil gelecekte) -> aktif", () => {
    const s = evaluateWelcome(input({ ebay: [{ paidUntil: FUTURE }] }));
    expect(s.paidUntil).toBe(FUTURE.toISOString());
    expect(s.packageKey).toBe(`u1:${FUTURE.toISOString()}`);
    expect(s.hasEbay).toBe(true);
  });
  it("Amazon ve Shopify paidUntil sayılır, hasEbay false", () => {
    expect(evaluateWelcome(input({ amazon: [{ paidUntil: FUTURE }] }))).toMatchObject({ paidUntil: FUTURE.toISOString(), hasEbay: false });
    expect(evaluateWelcome(input({ shopify: [{ paidUntil: FUTURE }] })).paidUntil).toBe(FUTURE.toISOString());
  });
  it("Etsy: active + paid + planExpiresAt gelecekte -> aktif", () => {
    expect(evaluateWelcome(input({ etsy: [etsyPaid] })).paidUntil).toBe(FUTURE.toISOString());
  });
  it("Etsy: ödeme beklemede / pasif / süresi dolmuş / süresiz kayıt -> aktif değil", () => {
    for (const e of [
      { ...etsyPaid, paymentStatus: "pending" },
      { ...etsyPaid, status: "paused" },
      { ...etsyPaid, planExpiresAt: PAST },
      { ...etsyPaid, planExpiresAt: null },
    ]) {
      expect(evaluateWelcome(input({ etsy: [e] })).packageKey).toBeNull();
    }
  });
  it("yalnız deneme (paidUntil yok) -> paket yok", () => {
    const s = evaluateWelcome(input({ ebay: [{ paidUntil: null }], amazon: [{ paidUntil: null }] }));
    expect(s.packageKey).toBeNull();
    expect(s.hasEbay).toBe(true);
  });
  it("süresi dolmuş paket -> paket yok", () => {
    expect(evaluateWelcome(input({ ebay: [{ paidUntil: PAST }], shopify: [{ paidUntil: NOW }] })).packageKey).toBeNull();
  });
  it("birden çok platformda en geç bitiş anahtarı belirler", () => {
    const s = evaluateWelcome(input({ ebay: [{ paidUntil: FUTURE }], amazon: [{ paidUntil: FUTURE2 }], etsy: [etsyPaid] }));
    expect(s.paidUntil).toBe(FUTURE2.toISOString());
  });
  it("Telegram bağlıysa linked true; bot hazır değilse botReady false", () => {
    const s = evaluateWelcome(input({ ebay: [{ paidUntil: FUTURE }], telegramChatId: "555111", botReady: false }));
    expect(s).toMatchObject({ linked: true, botReady: false });
  });
  it("admin ve Kaptan (operator) rolü paketli olsa da paket görmez", () => {
    for (const role of ["admin", "operator"]) {
      expect(evaluateWelcome(input({ role, ebay: [{ paidUntil: FUTURE }] })).packageKey).toBeNull();
    }
  });
});

describe("shouldShowWelcome", () => {
  const base = { paidUntil: FUTURE.toISOString(), packageKey: "u1:k1", hasEbay: true, linked: false, botReady: true };
  it("tüm koşullar sağlanınca gösterir", () => expect(shouldShowWelcome(base, null)).toBe(true));
  it("veri yok / paket yok / bağlı / bot hazır değil -> göstermez", () => {
    expect(shouldShowWelcome(undefined, null)).toBe(false);
    expect(shouldShowWelcome({ ...base, packageKey: null, paidUntil: null }, null)).toBe(false);
    expect(shouldShowWelcome({ ...base, linked: true }, null)).toBe(false);
    expect(shouldShowWelcome({ ...base, botReady: false }, null)).toBe(false);
  });
  it("bu paket için kapatıldıysa göstermez, yeni paket anahtarıyla tekrar gösterir", () => {
    expect(shouldShowWelcome(base, "u1:k1")).toBe(false);
    expect(shouldShowWelcome({ ...base, packageKey: "u1:k2" }, "u1:k1")).toBe(true);
  });
});

describe("isWelcomePathAllowed", () => {
  it("müşteri sayfalarında açık; kaptan/partner/tedarikçi/admin alanlarında kapalı", () => {
    for (const p of ["/dashboard", "/dashboard/listings", "/etsy", "/amazon", "/shopify"]) expect(isWelcomePathAllowed(p)).toBe(true);
    for (const p of ["/dashboard/kaptan", "/dashboard/kaptan/ayarlar", "/dashboard/partner/x", "/dashboard/tedarikci", "/admin/etsy"]) {
      expect(isWelcomePathAllowed(p)).toBe(false);
    }
    expect(isWelcomePathAllowed(null)).toBe(false);
  });
});

describe("msUntilRenewal", () => {
  it("bitişten 1 dk önce yeniler", () => {
    expect(msUntilRenewal(15 * 60_000, 0)).toBe(15 * 60_000 - WELCOME_RENEW_MARGIN_MS);
  });
  it("bitişe çok az kaldıysa ya da geçtiyse en az 5 sn bekler (hızlı döngü yok)", () => {
    expect(msUntilRenewal(1000, 0)).toBe(5000);
    expect(msUntilRenewal(0, 10_000)).toBe(5000);
  });
});

describe("GET /api/user/telegram-welcome", () => {
  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = "CUSTTOKEN";
    process.env.TELEGRAM_BOT_USERNAME = "LeanAutomationBot";
    db.session = { user: { id: "u1" } };
    db.users = [
      { id: "u1", role: "user", telegramChatId: null },
      { id: "u2", role: "user", telegramChatId: null },
    ];
    db.ebay = [];
    db.amazon = [];
    db.shopify = [];
    db.etsy = [];
    db.wheres = [];
  });
  const call = () => GET(new Request("http://x/api/user/telegram-welcome") as never, { params: Promise.resolve({}) } as never);

  it("oturum yoksa 401", async () => {
    db.session = null;
    expect((await call()).status).toBe(401);
  });
  it("yalnız oturumdaki kullanıcının mağazalarına bakar (başkasının paketi sızmaz)", async () => {
    const far = new Date(Date.now() + 30 * 86_400_000);
    db.ebay = [{ userId: "u2", paidUntil: far }];
    db.etsy = [{ userId: "u2", status: "active", paymentStatus: "paid", planExpiresAt: far }];
    const j = await (await call()).json();
    expect(j.packageKey).toBeNull();
    expect(j.hasEbay).toBe(false);
    expect(db.wheres.length).toBe(4);
    expect(db.wheres.every((w) => (w as { userId: string }).userId === "u1")).toBe(true);
  });
  it("kullanıcının ücretli Shopify paketi + bağlı değil + bot hazır -> gösterilecek durum", async () => {
    const far = new Date(Date.now() + 30 * 86_400_000);
    db.shopify = [{ userId: "u1", paidUntil: far }];
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ paidUntil: far.toISOString(), linked: false, botReady: true, hasEbay: false });
  });
  it("Telegram zaten bağlıysa linked true", async () => {
    db.users[0].telegramChatId = "555111";
    db.amazon = [{ userId: "u1", paidUntil: new Date(Date.now() + 86_400_000) }];
    expect((await (await call()).json()).linked).toBe(true);
  });
  it("bot kurulu değilse botReady false", async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    db.ebay = [{ userId: "u1", paidUntil: new Date(Date.now() + 86_400_000) }];
    expect((await (await call()).json()).botReady).toBe(false);
  });
});
