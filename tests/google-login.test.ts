import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  account: { findUnique: vi.fn() },
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  referral: vi.fn(), hash: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { account: m.account, user: m.user } }));
vi.mock("@/lib/referral", () => ({ ensureReferralCode: m.referral, REFERRAL_REWARD_DAYS: 7 }));
vi.mock("bcryptjs", () => ({ default: { hash: m.hash } }));

import { resolveGoogleLogin } from "@/lib/google-login";

beforeEach(() => {
  vi.resetAllMocks();
  m.account.findUnique.mockResolvedValue(null);
  m.user.findUnique.mockResolvedValue(null);
  m.user.create.mockResolvedValue({ id: "u1", email: "new@example.com", plan: "free", createdAt: new Date() });
  m.hash.mockResolvedValue("hashed-random");
});

describe("Google login", () => {
  it("email veya doğrulama yoksa reddeder", async () => {
    expect(await resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: false })).toBe("/login?hata=google-eposta");
    expect(await resolveGoogleLogin({ googleId: null, email: "a@b.com", emailVerified: true })).toBe("/login?hata=google-eposta");
  });
  it("mevcut Google hesabını kabul eder", async () => {
    m.account.findUnique.mockResolvedValue({ userId: "u1" });
    expect(await resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: true })).toBe(true);
    expect(m.user.create).not.toHaveBeenCalled();
  });
  it("var olan e-postayı otomatik bağlamaz", async () => {
    m.user.findUnique.mockResolvedValue({ id: "u1" });
    expect(await resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: true })).toBe("/login?hata=google-kayitli");
  });
  it("yeni kullanıcıyı davet koduyla ve token olmadan oluşturur", async () => {
    expect(await resolveGoogleLogin({ googleId: "g1", email: " New@Example.com ", emailVerified: true, referralCode: " ref1 " })).toBe(true);
    expect(m.user.create.mock.calls[0][0].data).toMatchObject({ email: "new@example.com", plan: "free", accounts: { create: { type: "oidc", provider: "google", providerAccountId: "g1" } } });
    expect(m.user.create.mock.calls[0][0].data).not.toHaveProperty("access_token");
    expect(m.user.create.mock.calls[0][0].data).not.toHaveProperty("refresh_token");
  });
  it("iki eşzamanlı istekte P2002 sonrası oluşan hesabı kabul eder", async () => {
    let calls = 0;
    let accountChecks = 0;
    let finishFirst!: () => void;
    m.user.create.mockImplementation(() => {
      calls++;
      if (calls === 1) return new Promise((resolve) => { finishFirst = () => resolve({ id: "u1" }); });
      return Promise.reject(Object.assign(new Error("unique"), { code: "P2002" }));
    });
    m.account.findUnique.mockImplementation(() => ++accountChecks <= 2 ? Promise.resolve(null) : Promise.resolve({ userId: "u1" }));
    const first = resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: true });
    await Promise.resolve();
    const second = resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: true });
    expect(await second).toBe(true);
    finishFirst();
    expect(await first).toBe(true);
  });
  it("P2002 sonrası Google hesabı yoksa kayıtlı uyarısı verir", async () => {
    m.user.create.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    expect(await resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: true })).toBe("/login?hata=google-kayitli");
  });
  it("diğer hataları genel giriş hatasına çevirir", async () => {
    m.user.create.mockRejectedValueOnce(new Error("db failed"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await resolveGoogleLogin({ googleId: "g1", email: "a@b.com", emailVerified: true })).toBe("/login?hata=google");
  });
});
