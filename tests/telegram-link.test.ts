import { beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
  id: string;
  role: string;
  isAffiliate: boolean;
  telegramChatId: string | null;
  telegramLinkTokenHash: string | null;
  telegramLinkExpiresAt: Date | null;
  telegramLinkBot: string | null;
}

const db = vi.hoisted(() => ({ rows: [] as Row[] }));

vi.mock("@/lib/prisma", () => {
  const matches = (r: Row, w: Record<string, unknown>): boolean => {
    if (w.id !== undefined && r.id !== w.id) return false;
    if (w.telegramLinkTokenHash !== undefined && r.telegramLinkTokenHash !== w.telegramLinkTokenHash) return false;
    if (w.telegramLinkBot !== undefined && r.telegramLinkBot !== w.telegramLinkBot) return false;
    const exp = w.telegramLinkExpiresAt as { gt: Date } | undefined;
    if (exp && !(r.telegramLinkExpiresAt && r.telegramLinkExpiresAt > exp.gt)) return false;
    return true;
  };
  return {
    prisma: {
      user: {
        update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
          const r = db.rows.find((x) => x.id === where.id)!;
          Object.assign(r, data);
          return r;
        },
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const r = db.rows.find((x) => matches(x, where));
          return r ? { id: r.id, role: r.role, isAffiliate: r.isAffiliate } : null;
        },
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
          const hit = db.rows.filter((x) => matches(x, where));
          hit.forEach((r) => Object.assign(r, data));
          return { count: hit.length };
        },
        findUnique: async ({ where }: { where: { id: string } }) => db.rows.find((x) => x.id === where.id) ?? null,
      },
    },
  };
});

import {
  buildStartUrl,
  consumeLinkToken,
  createLinkToken,
  hashLinkToken,
  isOpsEligible,
  isValidLinkToken,
  LINK_TOKEN_TTL_MS,
} from "@/lib/telegram-link";

const NOW = new Date("2026-12-15T10:00:00Z");

function user(id: string, extra: Partial<Row> = {}): Row {
  return {
    id,
    role: "user",
    isAffiliate: false,
    telegramChatId: null,
    telegramLinkTokenHash: null,
    telegramLinkExpiresAt: null,
    telegramLinkBot: null,
    ...extra,
  };
}

beforeEach(() => {
  db.rows = [user("u1"), user("u2")];
});

describe("createLinkToken", () => {
  it("üretilen jeton Telegram start kuralına uyar (base64url, ≤64)", async () => {
    const token = await createLinkToken("u1", "customer", NOW);
    expect(token).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(token.length).toBe(32);
    expect(isValidLinkToken(token)).toBe(true);
  });

  it("ham jeton saklanmaz; yalnız sha256 hex + 15 dk son kullanma + bot", async () => {
    const token = await createLinkToken("u1", "ops", NOW);
    const row = db.rows[0];
    expect(row.telegramLinkTokenHash).toBe(hashLinkToken(token));
    expect(row.telegramLinkTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.telegramLinkExpiresAt?.getTime()).toBe(NOW.getTime() + LINK_TOKEN_TTL_MS);
    expect(row.telegramLinkBot).toBe("ops");
  });

  it("her çağrı öncekini geçersiz kılar", async () => {
    const first = await createLinkToken("u1", "customer", NOW);
    const second = await createLinkToken("u1", "customer", NOW);
    expect(first).not.toBe(second);
    expect(await consumeLinkToken(first, "111111", "customer", NOW)).toBeNull();
    expect(await consumeLinkToken(second, "111111", "customer", NOW)).not.toBeNull();
  });
});

describe("consumeLinkToken", () => {
  it("bir kez başarılı olur, ikincisi null; sohbet kaydedilir, jeton temizlenir", async () => {
    const token = await createLinkToken("u1", "customer", NOW);
    const first = await consumeLinkToken(token, "555000111", "customer", NOW);
    expect(first).toEqual({ id: "u1", role: "user", isAffiliate: false });
    expect(db.rows[0]).toMatchObject({
      telegramChatId: "555000111",
      telegramLinkTokenHash: null,
      telegramLinkExpiresAt: null,
      telegramLinkBot: null,
    });
    expect(await consumeLinkToken(token, "555000111", "customer", NOW)).toBeNull();
  });

  it("süresi dolmuş jeton null döner", async () => {
    const token = await createLinkToken("u1", "customer", NOW);
    const later = new Date(NOW.getTime() + LINK_TOKEN_TTL_MS + 1000);
    expect(await consumeLinkToken(token, "555000111", "customer", later)).toBeNull();
    expect(db.rows[0].telegramChatId).toBeNull();
  });

  it("bilinmeyen ve bozuk biçimli jetonlar null döner", async () => {
    await createLinkToken("u1", "customer", NOW);
    expect(await consumeLinkToken("A".repeat(32), "555000111", "customer", NOW)).toBeNull();
    for (const bad of ["", "kisa", "a b c d e f g h i j k l m n o p", "x".repeat(65), "é".repeat(30), "../../etc/passwd-xxxxxxxx"]) {
      expect(await consumeLinkToken(bad, "555000111", "customer", NOW)).toBeNull();
    }
  });

  it("aynı sohbet başka hesapta da olabilir", async () => {
    const t1 = await createLinkToken("u1", "customer", NOW);
    const t2 = await createLinkToken("u2", "customer", NOW);
    expect(await consumeLinkToken(t1, "777000111", "customer", NOW)).not.toBeNull();
    expect(await consumeLinkToken(t2, "777000111", "customer", NOW)).not.toBeNull();
    expect(db.rows.map((r) => r.telegramChatId)).toEqual(["777000111", "777000111"]);
  });

  it("müşteri botu için üretilen jeton ekip botunda tüketilemez ve tersi", async () => {
    const customerToken = await createLinkToken("u1", "customer", NOW);
    expect(await consumeLinkToken(customerToken, "555000111", "ops", NOW)).toBeNull();
    expect(db.rows[0].telegramChatId).toBeNull();
    expect(await consumeLinkToken(customerToken, "555000111", "customer", NOW)).not.toBeNull();

    const opsToken = await createLinkToken("u2", "ops", NOW);
    expect(await consumeLinkToken(opsToken, "555000222", "customer", NOW)).toBeNull();
    expect(await consumeLinkToken(opsToken, "555000222", "ops", NOW)).not.toBeNull();
  });
});

describe("yardımcılar", () => {
  it("buildStartUrl t.me bağlantısı kurar", () => {
    expect(buildStartUrl("LeanBot", "abc_DEF-123")).toBe("https://t.me/LeanBot?start=abc_DEF-123");
    expect(buildStartUrl("@LeanBot", "tok")).toBe("https://t.me/LeanBot?start=tok");
  });

  it("isOpsEligible: operator/admin/partner evet, sıradan müşteri hayır", () => {
    expect(isOpsEligible({ role: "operator", isAffiliate: false })).toBe(true);
    expect(isOpsEligible({ role: "admin", isAffiliate: false })).toBe(true);
    expect(isOpsEligible({ role: "user", isAffiliate: true })).toBe(true);
    expect(isOpsEligible({ role: "user", isAffiliate: false })).toBe(false);
    process.env.ADMIN_EMAIL = "boss@example.com";
    expect(isOpsEligible({ role: "user", email: "boss@example.com", isAffiliate: false })).toBe(true);
    delete process.env.ADMIN_EMAIL;
  });
});
