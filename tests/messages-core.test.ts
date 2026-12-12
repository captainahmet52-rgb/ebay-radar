import { describe, test, expect } from "vitest";
import { ReplyBody, offPlatformProblem, canReplyTo, groupThreads, MANUAL_REPLY_MAX } from "@/lib/ebay/messages-core";

describe("ReplyBody", () => {
  test("kırpar ve kabul eder", () => {
    const r = ReplyBody.parse({ id: "m1", body: "  Merhaba, kargoda.  " });
    expect(r.body).toBe("Merhaba, kargoda.");
  });
  test("boş veya çok uzun → hata", () => {
    expect(ReplyBody.safeParse({ id: "m1", body: "   " }).success).toBe(false);
    expect(ReplyBody.safeParse({ id: "m1", body: "x".repeat(MANUAL_REPLY_MAX + 1) }).success).toBe(false);
    expect(ReplyBody.safeParse({ id: "m1", body: "x".repeat(MANUAL_REPLY_MAX) }).success).toBe(true);
  });
  test("id zorunlu", () => {
    expect(ReplyBody.safeParse({ body: "merhaba" }).success).toBe(false);
  });
});

describe("offPlatformProblem", () => {
  test.each([
    "Bana mail at: a.b@example.com",
    "Siteme bak https://example.com",
    "www.example.com",
    "Ara beni +90 532 123 45 67",
  ])("yasak içerik yakalanır: %s", (t) => expect(offPlatformProblem(t)).not.toBeNull());
  test("düz metin geçer", () => {
    expect(offPlatformProblem("Your order ships within 3 business days.")).toBeNull();
    expect(offPlatformProblem("Item #123 is size 10")).toBeNull();
  });
});

describe("canReplyTo", () => {
  const base = { messageId: "99", itemId: "1", sender: "bob", status: "escalated" };
  test("normal mesaj cevaplanabilir", () => expect(canReplyTo(base)).toBe(true));
  test("INR kaydı (inquiry:) cevaplanamaz", () => expect(canReplyTo({ ...base, messageId: "inquiry:5" })).toBe(false));
  test("zaten cevaplanmış / ürün veya alıcı yok", () => {
    expect(canReplyTo({ ...base, status: "replied" })).toBe(false);
    expect(canReplyTo({ ...base, itemId: null })).toBe(false);
    expect(canReplyTo({ ...base, sender: null })).toBe(false);
  });
});

describe("groupThreads", () => {
  test("alıcı+ürün bazında gruplar, son mesaja göre sıralar", () => {
    const items = [
      { id: "1", sender: "a", itemId: "X", createdAt: "2026-12-01T10:00:00Z" },
      { id: "2", sender: "b", itemId: "Y", createdAt: "2026-12-05T10:00:00Z" },
      { id: "3", sender: "a", itemId: "X", createdAt: "2026-12-03T10:00:00Z" },
      { id: "4", sender: "a", itemId: "Z", createdAt: "2026-12-02T10:00:00Z" },
    ];
    const t = groupThreads(items);
    expect(t.map((x) => x.key)).toEqual(["b|Y", "a|X", "a|Z"]);
    expect(t[1].messages.map((m) => m.id)).toEqual(["1", "3"]);
  });
  test("boş liste → boş", () => expect(groupThreads([])).toEqual([]));
});
