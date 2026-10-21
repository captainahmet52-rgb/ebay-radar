import { describe, test, expect } from "vitest";
import {
  ARCHIVE_PAUSED_AFTER_DAYS,
  CONTACTED_EXTENSION_HOURS,
  STOCK_ISSUE_REFUND_AFTER_HOURS,
  campaignsToPause,
  campaignsToResume,
  decideOpenStockIssue,
  hasOutOfStockItem,
  isMixedStockOrder,
  isOrderAlreadyHandled,
  planStockIssueAction,
  shouldArchivePausedListing,
  stockIssueDeadline,
} from "@/lib/shopify/stock-issues";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-10-21T12:00:00Z");

describe("hasOutOfStockItem", () => {
  test("yalnız 'out' stok sorunu sayılır — az stok/bilinmiyor siparişi durdurmaz", () => {
    expect(hasOutOfStockItem(["in_stock", "out"])).toBe(true);
    expect(hasOutOfStockItem(["low", "unknown", "in_stock"])).toBe(false);
    expect(hasOutOfStockItem([])).toBe(false);
  });
});

describe("stockIssueDeadline", () => {
  test("sipariş anından 48 saat sonrası", () => {
    expect(STOCK_ISSUE_REFUND_AFTER_HOURS).toBe(48);
    expect(stockIssueDeadline(NOW).getTime()).toBe(NOW.getTime() + 48 * HOUR);
  });
});

describe("planStockIssueAction", () => {
  const open = { status: "open", deadline: new Date(NOW.getTime() + 10 * HOUR) };

  test("'müşteriyle iletişime geçtim' süreyi şimdiden 72 saate uzatır", () => {
    const plan = planStockIssueAction(open, "contacted", NOW);
    expect(plan).toEqual({
      ok: true,
      needsRefund: false,
      next: { status: "contacted", deadline: new Date(NOW.getTime() + CONTACTED_EXTENSION_HOURS * HOUR) },
    });
  });

  test("uzatma bir kez yapılabilir (sonsuz erteleme yok)", () => {
    const plan = planStockIssueAction({ ...open, status: "contacted" }, "contacted", NOW);
    expect(plan.ok).toBe(false);
  });

  test("süre zaten 72 saatten uzunsa kısaltılmaz", () => {
    const far = new Date(NOW.getTime() + 100 * HOUR);
    const plan = planStockIssueAction({ status: "open", deadline: far }, "contacted", NOW);
    expect(plan.ok && plan.next.deadline).toEqual(far);
  });

  test("'çözüldü' otomatik iadeyi iptal eder", () => {
    expect(planStockIssueAction(open, "resolved", NOW)).toEqual({
      ok: true,
      needsRefund: false,
      next: { status: "resolved", deadline: open.deadline },
    });
  });

  test("'iade et' Shopify iadesi gerektirir", () => {
    const plan = planStockIssueAction({ ...open, status: "contacted" }, "refund", NOW);
    expect(plan).toMatchObject({ ok: true, needsRefund: true });
  });

  test("karışık siparişte (manual_required) satıcı çözüldü ya da iade diyebilir", () => {
    const manual = { status: "manual_required", deadline: null };
    expect(planStockIssueAction(manual, "resolved", NOW)).toMatchObject({ ok: true, next: { status: "resolved" } });
    expect(planStockIssueAction(manual, "refund", NOW)).toMatchObject({ ok: true, needsRefund: true });
    expect(planStockIssueAction(manual, "contacted", NOW).ok).toBe(false);
  });

  test("açık sorun yoksa hiçbir işlem yapılmaz (çift iade olmaz)", () => {
    for (const status of [null, "resolved", "restocked", "refunded", "auto_refunded"]) {
      expect(planStockIssueAction({ status, deadline: null }, "refund", NOW).ok).toBe(false);
    }
  });

  test("iadesi başarısız olan sorunda tekrar 'iade et' denenebilir", () => {
    const plan = planStockIssueAction({ status: "refund_failed", deadline: null }, "refund", NOW);
    expect(plan).toMatchObject({ ok: true, needsRefund: true });
  });
});

describe("decideOpenStockIssue", () => {
  const issue = { deadline: new Date(NOW.getTime() + HOUR) };
  const out = { stillOutOfStock: true, mixed: false };

  test("stok geri geldiyse sorun kendiliğinden kapanır", () => {
    expect(decideOpenStockIssue(issue, { stillOutOfStock: false, mixed: false }, NOW)).toBe("restocked");
    expect(
      decideOpenStockIssue({ deadline: new Date(NOW.getTime() - HOUR) }, { stillOutOfStock: false, mixed: true }, NOW)
    ).toBe("restocked");
  });

  test("stok yok ve süre dolmadıysa beklenir", () => {
    expect(decideOpenStockIssue(issue, out, NOW)).toBe("wait");
  });

  test("stok yok ve süre dolduysa otomatik iade", () => {
    expect(decideOpenStockIssue({ deadline: NOW }, out, NOW)).toBe("refund");
    expect(decideOpenStockIssue({ deadline: null }, out, NOW)).toBe("refund");
  });

  test("karışık siparişte süre dolsa da TÜM sipariş iptal edilmez — elle karar", () => {
    expect(decideOpenStockIssue({ deadline: NOW }, { stillOutOfStock: true, mixed: true }, NOW)).toBe("manual");
  });
});

describe("isMixedStockOrder", () => {
  test("tek kalem stoksuzsa karışık değil — otomatik iade uygun", () => {
    expect(isMixedStockOrder(["out"], false)).toBe(false);
    expect(isMixedStockOrder(["out", "out"], false)).toBe(false);
  });

  test("stoklu kalem ya da sistem dışı ürün varsa karışık", () => {
    expect(isMixedStockOrder(["out", "in_stock"], false)).toBe(true);
    expect(isMixedStockOrder(["out"], true)).toBe(true);
  });

  test("stoksuz kalem yoksa karışık sayılmaz", () => {
    expect(isMixedStockOrder(["in_stock", "low"], true)).toBe(false);
  });
});

describe("isOrderAlreadyHandled", () => {
  const base = { cancelled: false, financialStatus: "PAID", fulfillmentStatus: "UNFULFILLED" };

  test("ödenmiş ve kargolanmamış sipariş iade edilebilir", () => {
    expect(isOrderAlreadyHandled(base)).toBe(false);
    expect(isOrderAlreadyHandled({ ...base, financialStatus: "PENDING" })).toBe(false);
  });

  test("satıcı ürünü başka yerden bulup kargoladıysa DOKUNULMAZ", () => {
    expect(isOrderAlreadyHandled({ ...base, fulfillmentStatus: "FULFILLED" })).toBe(true);
    expect(isOrderAlreadyHandled({ ...base, fulfillmentStatus: "PARTIALLY_FULFILLED" })).toBe(true);
    expect(isOrderAlreadyHandled({ ...base, fulfillmentStatus: "IN_PROGRESS" })).toBe(true);
  });

  test("Shopify'da iptal/iade edilmişse tekrar iade edilmez", () => {
    expect(isOrderAlreadyHandled({ ...base, cancelled: true })).toBe(true);
    expect(isOrderAlreadyHandled({ ...base, financialStatus: "REFUNDED" })).toBe(true);
    expect(isOrderAlreadyHandled({ ...base, financialStatus: "PARTIALLY_REFUNDED" })).toBe(true);
    expect(isOrderAlreadyHandled({ ...base, financialStatus: "VOIDED" })).toBe(true);
  });
});

describe("shouldArchivePausedListing", () => {
  test(`${ARCHIVE_PAUSED_AFTER_DAYS} günden uzun duraklatılan ürün arşivlenir`, () => {
    const day = 24 * HOUR;
    expect(shouldArchivePausedListing(new Date(NOW.getTime() - 15 * day), NOW)).toBe(true);
    expect(shouldArchivePausedListing(new Date(NOW.getTime() - 13 * day), NOW)).toBe(false);
    expect(shouldArchivePausedListing(null, NOW)).toBe(false);
  });
});

describe("Meta kampanyası seçimi", () => {
  const campaigns = [
    { id: "a", status: "ACTIVE", autoPausedReason: null },
    { id: "b", status: "PAUSED", autoPausedReason: null }, // kullanıcı elle durdurmuş
    { id: "c", status: "PAUSED", autoPausedReason: "listing_paused" },
    { id: "d", status: "ARCHIVED", autoPausedReason: null },
  ];

  test("ürün duraklayınca yalnız AKTİF kampanyalar durdurulur", () => {
    expect(campaignsToPause(campaigns).map((c) => c.id)).toEqual(["a"]);
  });

  test("ürün geri gelince yalnız SİSTEMİN durdurdukları açılır — elle durdurulana dokunulmaz", () => {
    expect(campaignsToResume(campaigns).map((c) => c.id)).toEqual(["c"]);
  });
});
