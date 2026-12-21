import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  opsStore: new Map<string, unknown>(),
  listingFind: vi.fn(),
  accountFind: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    listing: { findUnique: mocks.listingFind },
    ebayAccount: { findUnique: mocks.accountFind },
    adminNotification: { findFirst: mocks.findFirst, create: mocks.create },
    user: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/ops/settings", () => ({
  getOps: vi.fn(async (k: string, fb: unknown) => (mocks.opsStore.has(k) ? mocks.opsStore.get(k) : fb)),
  setOps: vi.fn(async (k: string, v: unknown) => void mocks.opsStore.set(k, v)),
}));

import { createIfNotDuplicate, ownerLevelFor } from "@/lib/admin-notify";
import { attachFailureAlert, cleanRoutePath, humanizeFailure, siteErrorText } from "@/lib/ops/failure-alerts";
import { formatPauseDate, nextMonthStartUtc } from "@/lib/ebay/limit-pause";
import { sanitizeAlertText } from "@/lib/ops/alert-text";
import { onRequestError } from "@/instrumentation";

const fetchMock = vi.fn();

function sentTexts(): string[] {
  return fetchMock.mock.calls.map((c) => JSON.parse(String(c[1].body)).text as string);
}

beforeEach(() => {
  process.env.TELEGRAM_OPS_BOT_TOKEN = "OPSTOKEN";
  process.env.TELEGRAM_BOT_TOKEN = "CUSTTOKEN";
  process.env.TELEGRAM_OWNER_CHAT_ID = "9000001";
  delete process.env.ADMIN_EMAIL;
  mocks.opsStore.clear();
  mocks.findFirst.mockReset();
  mocks.create.mockReset();
  mocks.create.mockResolvedValue({});
  mocks.listingFind.mockReset();
  mocks.accountFind.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TELEGRAM_OWNER_CHAT_ID;
  delete process.env.NEXT_RUNTIME;
});

describe("createIfNotDuplicate → sahibe Telegram", () => {
  it("yalnız yeni oluşan satır sahibe gider (ekip botu), tekilleştirilen gitmez", async () => {
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "var" });
    const row = { type: "balance_empty", title: "Bakiye yetersiz", message: "detay", userId: "u1" };
    expect(await createIfNotDuplicate(row)).toBe(true);
    expect(await createIfNotDuplicate(row)).toBe(false);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/botOPSTOKEN/");
    expect(sentTexts()[0]).toContain("🔴 ACİL");
    expect(sentTexts()[0]).toContain("Bakiye yetersiz");
  });

  it("kritik tipler acil, diğerleri bilgi", async () => {
    expect(ownerLevelFor("balance_empty")).toBe("urgent");
    expect(ownerLevelFor("ebay_store_disconnected")).toBe("urgent");
    expect(ownerLevelFor("shopify_auto_fulfill_failed")).toBe("urgent");
    expect(ownerLevelFor("balance_low")).toBe("info");
    expect(ownerLevelFor("scraper_quota_low")).toBe("info");
    mocks.findFirst.mockResolvedValue(null);
    await createIfNotDuplicate({ type: "balance_low", title: "Bakiye azaldı", message: "m" });
    expect(sentTexts()[0]).toContain("🟡 Bilgi");
  });

  it("Telegram hatası kaydı bozmaz", async () => {
    mocks.findFirst.mockResolvedValue(null);
    fetchMock.mockRejectedValue(new Error("ağ"));
    await expect(createIfNotDuplicate({ type: "balance_low", title: "t", message: "m" })).resolves.toBe(true);
  });
});

describe("worker failed dinleyicisi", () => {
  function fakeWorker() {
    const handlers: Record<string, (job: unknown, err: Error) => void> = {};
    return { name: "poll-orders", on: (ev: string, fn: (job: unknown, err: Error) => void) => void (handlers[ev] = fn), handlers };
  }

  it("mesajı 200 karaktere kısaltır, e-posta/anahtar/sorgu dizesini temizler", async () => {
    const w = fakeWorker();
    attachFailureAlert(w as never);
    const secret = "sk_live_" + "a".repeat(40);
    const err = new Error(`Hata ali@example.com token=${secret} https://api.x.com/v1?key=${secret} ${"x ".repeat(300)}`);
    w.handlers.failed({ name: "job", attemptsMade: 1, opts: { attempts: 1 } }, err);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const text = sentTexts()[0];
    expect(text).toContain("eBay sipariş çekme olmadı.");
    expect(text).not.toContain("ali@example.com");
    expect(text).not.toContain(secret);
    expect(text).not.toContain("key=");
    const msgPart = text.split("olmadı.\n")[1];
    expect(msgPart.length).toBeLessThanOrEqual(200);
  });

  it("aynı hata 30 dk içinde bir kez gider (sayı farkı aynı hata sayılır); başka kuyruk ayrı", async () => {
    const w = fakeWorker();
    attachFailureAlert(w as never);
    const fail = (n: number) => w.handlers.failed({ name: "j", attemptsMade: 1, opts: { attempts: 1 } }, new Error(`sipariş ${n} bulunamadı`));
    fail(111);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fail(222);
    fail(333);
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const w2 = { ...fakeWorker(), name: "update-listing" };
    attachFailureAlert(w2 as never);
    w2.handlers.failed({ name: "j", attemptsMade: 1, opts: { attempts: 1 } }, new Error("sipariş 1 bulunamadı"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("yeniden deneme hakkı varken (son deneme değil) bildirmez", async () => {
    const w = fakeWorker();
    attachFailureAlert(w as never);
    w.handlers.failed({ name: "j", attemptsMade: 1, opts: { attempts: 3 } }, new Error("geçici"));
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("metin biçimi", () => {
    expect(humanizeFailure("q", "j", new Error("boom"))?.text).toBe("q olmadı.\nboom");
    expect(sanitizeAlertText("a".repeat(500)).length).toBeLessThanOrEqual(200);
  });

  it("listingId'den mağaza + ürün bağlamı alır; arama hatası bildirimi bozmaz", async () => {
    const w = { ...fakeWorker(), name: "publish-listing" };
    attachFailureAlert(w as never);
    mocks.listingFind.mockResolvedValueOnce({ ebayAccount: { ebayUserId: "magaza_x" }, product: { title: "Çok uzun bir ürün adı ".repeat(5), asin: "B0" } });
    w.handlers.failed({ name: "j", data: { listingId: "l1" }, attemptsMade: 1, opts: { attempts: 1 } }, new Error(EBAY_25002));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(mocks.listingFind).toHaveBeenCalled();
    expect(sentTexts()[0]).toContain("magaza_x: Çok uzun");
    mocks.listingFind.mockRejectedValueOnce(new Error("db"));
    w.handlers.failed({ name: "j", data: { listingId: "l2" }, attemptsMade: 1, opts: { attempts: 1 } }, new Error(EBAY_25019));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentTexts()[1]).toContain("İlan yayınlama olmadı.");
  });
});

const EBAY_25002 =
  'eBay API hatası [POST /sell/inventory/v1/offer/425421977011/publish]: 400 Bad Request — {"errors":[{"errorId":25002,"message":"A user error has occurred. This listing would cause you to exceed the amount you can list. You can list up to USD 72.98 more in total sales this month. Please c';
const EBAY_25019 =
  'eBay API hatası [PUT /x]: 400 Bad Request — {"errors":[{"errorId":25019,"message":"Cannot revise listing. The item cannot be listed or modified. The title and/or description may contain improper words, or the listing or seller may be in violat';

describe("humanizeFailure", () => {
  it("SP-API yapılandırılmadı → bildirim yok", () => {
    expect(humanizeFailure("amazon-poll-orders", "x", new Error("SP-API yapılandırılmadı — sipariş çekilemez (API en sonda bağlanacak)"))).toBeNull();
  });

  it("25002 limit dolu: Türkçe, 72,98 $, mağaza + ürün, 24 saat susturma", () => {
    const h = humanizeFailure("publish-listing", "publish-listing", new Error(EBAY_25002), { store: "magaza_x", product: "Su şişesi" });
    expect(h?.text).toBe(
      "magaza_x: Su şişesi — İlan yayınlama olmadı.\nMağazanın bu ayki eBay satış tutarı limiti doldu (72,98 $ daha listelenebilir). Ay dönünce yükleme devam eder. " +
        `Bu mağazaya yükleme ${formatPauseDate(nextMonthStartUtc())} tarihine kadar durduruldu.`,
    );
    expect(h?.dedupeKey).toBe("ebay.25002.magaza_x");
    expect(h?.dedupeMs).toBe(24 * 60 * 60 * 1000);
    expect(humanizeFailure("publish-listing", undefined, new Error(EBAY_25002))?.dedupeKey).toBe("ebay.25002.publish-listing");
  });

  it("25019 mağaza kısıtlaması", () => {
    const h = humanizeFailure("update-listing", undefined, new Error(EBAY_25019), { store: "m" });
    expect(h?.text).toBe(
      "m: İlan güncelleme olmadı.\neBay bu ilanı engelledi (kod 25019). Genelde mağaza kısıtlaması: eBay Mesajlar'daki kısıtlama yazısına bakılmalı.",
    );
    expect(h?.dedupeKey).toBe("ebay.25019.m");
  });

  it("bilinmeyen eBay kodu: ilk ~120 karakter İngilizce mesaj, normal susturma", () => {
    const h = humanizeFailure("publish-listing", undefined, new Error(`x {"errorId":99,"message":"${"Bad thing ".repeat(30)}"}`));
    expect(h?.text).toMatch(/^İlan yayınlama olmadı\.\neBay hatası \(kod 99\): Bad thing /);
    expect(h!.text.split("\n")[1].length).toBeLessThanOrEqual(150);
    expect(h?.dedupeKey).toMatch(/^worker\.publish-listing\./);
    expect(h?.dedupeMs).toBe(30 * 60 * 1000);
  });

  it("eBay dışı hata: temizlenmiş mesaj, bilinmeyen kuyruk adı korunur", () => {
    const h = humanizeFailure("etsy-x", "j", new Error("boom ali@example.com"));
    expect(h?.text).toBe("etsy-x olmadı.\nboom [e-posta]");
    expect(h?.dedupeKey).toMatch(/^worker\.etsy-x\./);
  });
});

describe("onRequestError", () => {
  const request = { path: "/api/orders/42?token=SECRET123&email=a@b.com", method: "POST" };

  it("mesaj yolu sorgu dizesiz yazar", () => {
    expect(cleanRoutePath("/api/x?token=1#h")).toBe("/api/x");
    expect(siteErrorText("/api/orders/[id]", new Error("boom"))).toBe("Site hatası: /api/orders/[id] — boom");
  });

  it("nodejs runtime'ında sahibe gider; başlık/sorgu/gövde içermez; 30 dk içinde tekrar gitmez", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    await onRequestError(new Error("Veritabanı bağlanamadı"), request, { routePath: "/api/orders/[id]", routeType: "route" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const text = sentTexts()[0];
    expect(text).toContain("Site hatası: /api/orders/[id] — Veritabanı bağlanamadı");
    expect(text).not.toContain("SECRET123");
    expect(text).not.toContain("?");
    expect(String(fetchMock.mock.calls[0][0])).toContain("/botOPSTOKEN/");
    await onRequestError(new Error("Veritabanı bağlanamadı"), request, { routePath: "/api/orders/[id]", routeType: "route" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("routePath yoksa istek yolundan sorgu atılarak kullanılır", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    await onRequestError(new Error("x"), request, {});
    expect(sentTexts()[0]).toContain("/api/orders/42 —");
  });

  it("nodejs dışı runtime'da hiçbir şey yapmaz", async () => {
    process.env.NEXT_RUNTIME = "edge";
    await onRequestError(new Error("x"), request, { routePath: "/a" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
