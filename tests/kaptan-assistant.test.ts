import { describe, test, expect } from "vitest";
import { formatSnapshot, redactText, relativeTime, type SnapshotData } from "@/lib/kaptan/assistant-snapshot";
import { SYSTEM_PROMPT, messageSchema, toModelMessages } from "@/lib/kaptan/assistant";

const NOW = new Date("2026-12-14T12:00:00Z");
const min = (m: number) => new Date(NOW.getTime() - m * 60_000);

const DATA: SnapshotData = {
  now: NOW,
  agents: [
    { name: "stok-1", role: "stock", market: "US", status: "active", lastSeenAt: min(2), todayCount: 120, totalCount: 5000, lastError: null, serverName: "VDS-A" },
    {
      name: "asin-1",
      role: "asin",
      market: "UK",
      status: "captcha",
      lastSeenAt: min(95),
      todayCount: 3,
      totalCount: 40,
      lastError: "Blocked, contact ali@example.com or +90 555 123 45 67 key=sk-ant-api03-abcdefghijklmnopqrstuvwxyz price $19.99",
      serverName: null,
    },
  ],
  servers: [{ name: "VDS-A", ip: "203.0.113.7", provider: "Hostinger", status: "active" }],
  tasks: [{ title: "Eklenti asin-1 durdu", priority: "urgent", openedAt: min(180) }],
  manualOrderAgesHours: [30, 12, 2],
  queue: [
    { kind: "product", status: "pending", count: 14 },
    { kind: "keyword", status: "failed", count: 2 },
  ],
};

describe("formatSnapshot", () => {
  const out = formatSnapshot(DATA);

  test("eklenti, sunucu, görev, sipariş ve kuyruk bölümleri var", () => {
    expect(out).toContain("stok-1 (stok kontrol, US)");
    expect(out).toContain("ÇEVRİMİÇİ, son sinyal 2 dk önce");
    expect(out).toContain("asin-1 (ASIN toplayıcı, UK)");
    expect(out).toContain("CAPTCHA bekliyor");
    expect(out).toContain("ÇEVRİMDIŞI, son sinyal 2 sa önce");
    expect(out).toContain("VDS-A · IP 203.0.113.7 · Hostinger");
    expect(out).toContain("Eklenti asin-1 durdu · ACİL · 3 saattir açık");
    expect(out).toContain("3 sipariş bekliyor · en eskiler: 30 sa, 12 sa, 2 sa");
    expect(out).toContain("ürün verisi: 14 bekliyor");
    expect(out).toContain("ASIN arama: 2 hatalı");
  });

  test("e-posta, telefon, anahtar ve para tutarı HİÇ görünmez", () => {
    expect(out).not.toMatch(/@example\.com/);
    expect(out).not.toMatch(/555 123/);
    expect(out).not.toContain("sk-ant");
    expect(out).not.toContain("19.99");
    expect(out).not.toContain("$");
    expect(out).toContain("[e-posta]");
  });

  test("boş veri düzgün yazılır", () => {
    const empty = formatSnapshot({ now: NOW, agents: [], servers: [], tasks: [], manualOrderAgesHours: [], queue: [] });
    expect(empty).toContain("Kayıtlı eklenti yok.");
    expect(empty).toContain("Bekleyen yok.");
    expect(empty).toContain("Kuyruk boş.");
  });

  test("snapshot tipinde fiyat/alıcı/satıcı alanı yok", () => {
    const keys = JSON.stringify(Object.keys(DATA)) + JSON.stringify(Object.keys(DATA.agents[0]));
    expect(keys).not.toMatch(/price|buyer|seller|email|phone|address|token|key/i);
  });
});

describe("redactText", () => {
  test("bağlantı, e-posta, uzun anahtar, tutar ve telefon temizlenir", () => {
    const r = redactText("see https://x.com/a?token=1 a@b.co AAAAAAAAAAAAAAAAAAAAAAAAAAAA £5,50 05551234567") ?? "";
    expect(r).toContain("[bağlantı]");
    expect(r).toContain("[e-posta]");
    expect(r).toContain("[gizli]");
    expect(r).toContain("…");
    expect(r).toContain("[sayı]");
    expect(r).not.toMatch(/5,50|05551234567|a@b\.co/);
  });
  test("uzun metin kısaltılır, boş null", () => {
    expect((redactText("x".repeat(500)) ?? "").length).toBeLessThanOrEqual(201);
    expect(redactText("")).toBeNull();
    expect(redactText(null)).toBeNull();
  });
});

describe("relativeTime", () => {
  test("birimler", () => {
    expect(relativeTime(null, NOW)).toBe("hiç görülmedi");
    expect(relativeTime(min(0), NOW)).toBe("az önce");
    expect(relativeTime(min(5), NOW)).toBe("5 dk önce");
    expect(relativeTime(min(180), NOW)).toBe("3 sa önce");
    expect(relativeTime(min(60 * 24 * 5), NOW)).toBe("5 gün önce");
  });
});

describe("istem ve bağlam", () => {
  test("sistem istemi güvenlik kurallarını içerir", () => {
    expect(SYSTEM_PROMPT).toMatch(/DEĞİŞTİREMEZSİN/);
    expect(SYSTEM_PROMPT).toMatch(/CAPTCHA/);
    expect(SYSTEM_PROMPT).toMatch(/numaralı adım/);
  });
  test("bağlam: son 20, ilk mesaj kullanıcıdan, yeni soru sonda", () => {
    const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 === 0 ? "user" : "assistant", content: `m${i}` }));
    const msgs = toModelMessages(history, "yeni");
    expect(msgs[0].role).toBe("user");
    expect(msgs[msgs.length - 1]).toEqual({ role: "user", content: "yeni" });
    expect(msgs.length).toBeLessThanOrEqual(21);
  });
  test("bağlam başı asistan mesajıysa atılır", () => {
    const msgs = toModelMessages([{ role: "assistant", content: "a" }, { role: "user", content: "u" }], "q");
    expect(msgs.map((m) => m.content)).toEqual(["u", "q"]);
  });
  test("mesaj doğrulama 1-2000 karakter", () => {
    expect(messageSchema.safeParse({ message: "  " }).success).toBe(false);
    expect(messageSchema.safeParse({ message: "a".repeat(2001) }).success).toBe(false);
    expect(messageSchema.safeParse({ message: "a".repeat(2000) }).success).toBe(true);
  });
});
