import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { TOKEN_PREFIX, generateToken, hashToken, readBearer } from "@/lib/extension-auth";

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
