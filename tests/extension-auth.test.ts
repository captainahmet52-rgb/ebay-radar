import { afterEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({ extensionToken: { findUnique: vi.fn(), update: vi.fn() }, user: { findUnique: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { TOKEN_PREFIX, authenticateOrderBot, generateToken, hashToken, readBearer } from "@/lib/extension-auth";

describe("eklenti anahtarı", () => {
  it("üretilen anahtar biçimi ve özeti", () => {
    const t = generateToken();
    expect(t.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(t.length).toBeGreaterThan(40);
    expect(hashToken(t)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(t)).not.toContain(t);
  });

  it("Bearer başlığını yalnız doğru biçimde kabul eder", () => {
    const t = generateToken();
    expect(readBearer(`Bearer ${t}`)).toBe(t);
    expect(readBearer(t)).toBeNull();
    expect(readBearer("Bearer abc")).toBeNull();
    expect(readBearer(null)).toBeNull();
  });
});

describe("yönetici anahtarı", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["rol user, e-posta ADMIN_EMAIL listesinde", "user", "admin@test.dev", "x@test.dev, admin@test.dev", "u1"],
    ["rol user, e-posta listede değil", "user", "musteri@test.dev", "admin@test.dev", null],
    ["rol operator, e-posta listede değil", "operator", "kaptan@test.dev", "admin@test.dev", null],
    ["ADMIN_EMAIL boş", "user", "admin@test.dev", "", null],
    ["rol admin", "admin", "baska@test.dev", "", "u1"],
  ])("%s", async (_name, role, email, adminEmail, expected) => {
    vi.stubEnv("ADMIN_EMAIL", adminEmail);
    db.extensionToken.findUnique.mockResolvedValue({ id: "t1", userId: "u1", revokedAt: null });
    db.extensionToken.update.mockResolvedValue({});
    db.user.findUnique.mockResolvedValue({ role, email });
    const req = new NextRequest("http://localhost/x", { headers: { authorization: `Bearer ${generateToken()}` } });
    expect(await authenticateOrderBot(req)).toBe(expected);
  });
});
