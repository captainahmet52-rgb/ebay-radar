import { describe, test, expect } from "vitest";
import {
  parseInquiryMembers,
  parseReturnMembers,
  parseCaseMembers,
  decideNotification,
  planNotifications,
  countdownTo,
  ebayCaseUrl,
  caseTelegramText,
  findClosedKeys,
  caseKey,
  MAX_INDIVIDUAL_NOTIFICATIONS,
} from "@/lib/ebay/cases-core";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const h = (n: number) => new Date(NOW.getTime() + n * 3600_000);

describe("parseInquiryMembers", () => {
  test("INR vakası alanlarını ayrıştırır; satıcı sırasındaysa respondBy dolar", () => {
    const rows = parseInquiryMembers({
      members: [
        {
          inquiryId: 5001,
          itemId: 2222,
          buyer: "buyer_a",
          inquiryStatusEnum: "WAITING_SELLER_RESPONSE",
          creationDate: { value: "2026-12-10T10:00:00.000Z" },
          respondByDate: { value: "2026-12-14T10:00:00.000Z" },
          claimAmount: { value: "81.0", currency: "USD" },
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "inquiry",
      externalId: "5001",
      itemId: "2222",
      buyer: "buyer_a",
      amount: 81,
      currency: "USD",
    });
    expect(rows[0].respondBy?.toISOString()).toBe("2026-12-14T10:00:00.000Z");
  });

  test("alıcıyı bekleyen vakada respondBy null (hatırlatma gitmez)", () => {
    const [r] = parseInquiryMembers({
      members: [{ inquiryId: "1", inquiryStatusEnum: "WAITING_BUYER_RESPONSE", respondByDate: { value: "2026-12-14T10:00:00.000Z" } }],
    });
    expect(r.respondBy).toBeNull();
  });

  test("members yok / boş gövde → boş dizi", () => {
    expect(parseInquiryMembers({})).toEqual([]);
    expect(parseInquiryMembers(null)).toEqual([]);
  });
});

describe("parseReturnMembers", () => {
  test("iade: itemId creationInfo.item içinden, respondBy sellerResponseDue'dan", () => {
    const [r] = parseReturnMembers({
      members: [
        {
          returnId: "R1",
          orderId: "O1",
          buyerLoginName: "b*****1",
          state: "RETURN_STARTED",
          creationInfo: { creationDate: { value: "2026-12-11T00:00:00.000Z" }, item: { itemId: "999" } },
          sellerResponseDue: { activityDue: "SELLER_APPROVE_REQUEST", respondByDate: { value: "2026-12-13T00:00:00.000Z" } },
          sellerTotalRefund: { estimatedRefundAmount: { value: 12.5, currency: "USD" } },
        },
      ],
    });
    expect(r).toMatchObject({ kind: "return", externalId: "R1", orderId: "O1", itemId: "999", status: "RETURN_STARTED", amount: 12.5 });
    expect(r.respondBy?.toISOString()).toBe("2026-12-13T00:00:00.000Z");
  });

  test("sellerResponseDue yoksa respondBy null", () => {
    const [r] = parseReturnMembers({ members: [{ returnId: 7, state: "ITEM_SHIPPED" }] });
    expect(r.respondBy).toBeNull();
    expect(r.externalId).toBe("7");
  });
});

describe("parseCaseMembers", () => {
  test("OPEN vakada respondBy dolu; WAITING_DELIVERY'de null", () => {
    const rows = parseCaseMembers({
      members: [
        { caseId: 1, caseStatusEnum: "OPEN", respondByDate: { value: "2026-12-13T00:00:00.000Z" }, itemId: 5 },
        { caseId: 2, caseStatusEnum: "WAITING_DELIVERY", respondByDate: { value: "2026-12-13T00:00:00.000Z" } },
      ],
    });
    expect(rows[0].respondBy).not.toBeNull();
    expect(rows[1].respondBy).toBeNull();
    expect(rows[0].kind).toBe("case");
  });

  test("geçersiz tarih → null (patlamaz)", () => {
    const [r] = parseCaseMembers({ members: [{ caseId: 3, caseStatusEnum: "OPEN", respondByDate: { value: "bozuk" } }] });
    expect(r.respondBy).toBeNull();
  });
});

describe("decideNotification", () => {
  test("hiç bildirilmemiş açık talep → new", () => {
    expect(decideNotification({ notifiedAt: null, respondBy: h(72), isOpen: true }, NOW)).toBe("new");
  });
  test("kapalı talep → none", () => {
    expect(decideNotification({ notifiedAt: null, respondBy: h(5), isOpen: false }, NOW)).toBe("none");
  });
  test("bildirilmiş ve 24 saatten fazla var → none", () => {
    expect(decideNotification({ notifiedAt: h(-30), respondBy: h(48), isOpen: true }, NOW)).toBe("none");
  });
  test("pencere (24s) içinde, bildirim pencereden önce → reminder", () => {
    expect(decideNotification({ notifiedAt: h(-30), respondBy: h(10), isOpen: true }, NOW)).toBe("reminder");
  });
  test("hatırlatma gittikten sonra (notifiedAt pencere içinde) → none (tek sefer)", () => {
    expect(decideNotification({ notifiedAt: h(-1), respondBy: h(10), isOpen: true }, NOW)).toBe("none");
  });
  test("süre geçmiş → hatırlatma yok", () => {
    expect(decideNotification({ notifiedAt: h(-50), respondBy: h(-1), isOpen: true }, NOW)).toBe("none");
  });
  test("respondBy yoksa yalnız ilk bildirim", () => {
    expect(decideNotification({ notifiedAt: h(-100), respondBy: null, isOpen: true }, NOW)).toBe("none");
  });
});

describe("planNotifications", () => {
  const mk = (n: number, decision: "new" | "reminder" = "new") =>
    Array.from({ length: n }, (_, i) => ({ key: `case:${decision}${i}`, decision }));

  test("ilk senkron → hepsi özet, tek tek yok", () => {
    const p = planNotifications(mk(12), true);
    expect(p.individual).toHaveLength(0);
    expect(p.summarized).toHaveLength(12);
  });
  test("limit aşımı → ilk N tek tek, kalanı özet", () => {
    const p = planNotifications(mk(8), false);
    expect(p.individual).toHaveLength(MAX_INDIVIDUAL_NOTIFICATIONS);
    expect(p.summarized).toHaveLength(8 - MAX_INDIVIDUAL_NOTIFICATIONS);
  });
  test("hatırlatmalar yenilerden önce gelir", () => {
    const p = planNotifications([...mk(2, "new"), ...mk(1, "reminder")], false);
    expect(p.individual[0].decision).toBe("reminder");
  });
});

describe("countdownTo", () => {
  test("null → null", () => expect(countdownTo(null, NOW)).toBeNull());
  test("24 saatten az → urgent", () => {
    const c = countdownTo(h(5), NOW);
    expect(c?.urgent).toBe(true);
    expect(c?.expired).toBe(false);
    expect(c?.label).toContain("5 saat");
  });
  test("3 gün → urgent değil, gün etiketi", () => {
    const c = countdownTo(h(72 + 2), NOW);
    expect(c?.urgent).toBe(false);
    expect(c?.label).toBe("3 gün 2 saat");
  });
  test("geçmiş → expired", () => {
    expect(countdownTo(h(-1), NOW)).toMatchObject({ expired: true, label: "Süre doldu" });
  });
  test("1 saatten az → dakika", () => {
    const c = countdownTo(new Date(NOW.getTime() + 20 * 60000), NOW);
    expect(c?.label).toBe("20 dk");
  });
});

describe("ebayCaseUrl + metinler", () => {
  test("pazara göre alan adı", () => {
    expect(ebayCaseUrl("return", "EBAY_GB")).toBe("https://www.ebay.co.uk/sh/ord/returns");
    expect(ebayCaseUrl("inquiry", "EBAY_DE")).toBe("https://resolutioncenter.ebay.de/");
    expect(ebayCaseUrl("case", "BILINMEYEN")).toBe("https://resolutioncenter.ebay.com/");
  });
  test("Telegram metni adres/telefon içermez, kuralı hatırlatır", () => {
    const t = caseTelegramText("magaza1", { kind: "inquiry", externalId: "5", itemId: "9", buyer: "bob", respondBy: h(5) }, "reminder", NOW);
    expect(t).toContain("SÜRE DOLMAK ÜZERE");
    expect(t).toContain("Süre dolarsa kararı eBay verir");
    expect(t).toContain("Kalan süre");
  });
});

describe("findClosedKeys", () => {
  test("görülmeyen açık talepler kapanır", () => {
    const seen = new Set([caseKey("return", "A")]);
    expect(findClosedKeys([caseKey("return", "A"), caseKey("return", "B")], seen)).toEqual(["return:B"]);
  });
});
