import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn() }));
vi.mock("@/lib/telegram", () => ({ notifyUserTelegram: vi.fn() }));

import { parsePrivilege, wasNoticedToday } from "@/lib/ebay/selling-limits";
import { parseGetUserResponse } from "@/lib/ebay/trading-parser";

describe("parsePrivilege", () => {
  it("sellingLimit adet + tutar + para birimi", () => {
    expect(parsePrivilege({ sellingLimit: { amount: { value: "2500.0", currency: "USD" }, quantity: 50 } })).toEqual({
      qty: 50,
      amount: 2500,
      currency: "USD",
    });
  });

  it("limit yok / bozuk → null", () => {
    expect(parsePrivilege({})).toEqual({ qty: null, amount: null, currency: null });
    expect(parsePrivilege(null)).toEqual({ qty: null, amount: null, currency: null });
    expect(parsePrivilege({ sellingLimit: { quantity: "abc" } }).qty).toBeNull();
  });
});

describe("wasNoticedToday", () => {
  const now = new Date("2026-12-12T15:00:00Z");
  it("aynı UTC günü → true, dün / hiç → false", () => {
    expect(wasNoticedToday(new Date("2026-12-12T01:00:00Z"), now)).toBe(true);
    expect(wasNoticedToday(new Date("2026-12-11T23:59:00Z"), now)).toBe(false);
    expect(wasNoticedToday(null, now)).toBe(false);
  });
});

describe("parseGetUserResponse", () => {
  it("geri bildirim puanı + kayıt tarihi", () => {
    const xml = `<?xml version="1.0"?><GetUserResponse xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>Success</Ack>
      <User><FeedbackScore>42</FeedbackScore><RegistrationDate>2025-03-01T10:00:00.000Z</RegistrationDate></User></GetUserResponse>`;
    const r = parseGetUserResponse(xml);
    expect(r.ack).toBe("Success");
    expect(r.feedbackScore).toBe(42);
    expect(r.registrationDate?.toISOString()).toBe("2025-03-01T10:00:00.000Z");
  });

  it("alanlar yoksa null", () => {
    const r = parseGetUserResponse("<GetUserResponse><Ack>Failure</Ack></GetUserResponse>");
    expect(r).toEqual({ ack: "Failure", feedbackScore: null, registrationDate: null });
  });
});
