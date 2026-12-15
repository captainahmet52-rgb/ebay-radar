import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userId: "u1" as string | null,
  findUnique: vi.fn(),
  update: vi.fn(),
}));

// next-auth vitest'te çözülmez: requireAuth'un geçişli hâli (oturum yoksa 401)
vi.mock("@/lib/api-helpers", () => ({
  requireAuth: (handler: (req: unknown, ctx: { userId: string }) => unknown) => async (req: unknown) => {
    if (!mocks.userId) return new Response(JSON.stringify({ error: "Giriş gerekli" }), { status: 401 });
    return handler(req, { userId: mocks.userId });
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => mocks.findUnique(...a), update: (...a: unknown[]) => mocks.update(...a) } },
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ allowed: true, remaining: 9, retryAfterSeconds: 0 }) }));

import { POST } from "@/app/api/settings/telegram/link/route";

function call(body: unknown) {
  return POST(
    new Request("http://localhost/api/settings/telegram/link", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({}) } as never
  ) as Promise<Response>;
}

beforeEach(() => {
  mocks.userId = "u1";
  mocks.findUnique.mockReset();
  mocks.update.mockReset();
  mocks.update.mockResolvedValue({});
  mocks.findUnique.mockResolvedValue({ role: "user", email: "m@example.com", isAffiliate: false });
  process.env.TELEGRAM_BOT_TOKEN = "cust-token";
  process.env.TELEGRAM_BOT_USERNAME = "LeanCustomerBot";
  process.env.TELEGRAM_OPS_BOT_TOKEN = "ops-token";
  process.env.TELEGRAM_OPS_BOT_USERNAME = "LeanOpsBot";
  delete process.env.ADMIN_EMAIL;
});

describe("POST /api/settings/telegram/link", () => {
  it("giriş yoksa reddeder", async () => {
    mocks.userId = null;
    expect((await call({ bot: "customer" })).status).toBe(401);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("bot env'i eksikse 400 + 'henüz kurulmadı'", async () => {
    delete process.env.TELEGRAM_BOT_USERNAME;
    const res = await call({ bot: "customer" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Telegram botu henüz kurulmadı" });
    delete process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_USERNAME = "LeanCustomerBot";
    expect((await call({ bot: "customer" })).status).toBe(400);
  });

  it("başarıda t.me bağlantısı ve son kullanma döner; jeton müşteri botu için yazılır", async () => {
    const res = await call({ bot: "customer" });
    expect(res.status).toBe(200);
    const j = (await res.json()) as { url: string; expiresAt: string };
    expect(j.url).toMatch(/^https:\/\/t\.me\/LeanCustomerBot\?start=[A-Za-z0-9_-]{32}$/);
    expect(new Date(j.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const data = mocks.update.mock.calls[0][0].data;
    expect(data.telegramLinkBot).toBe("customer");
    expect(data.telegramLinkTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(j.url).not.toContain(data.telegramLinkTokenHash);
  });

  it("gövde yoksa varsayılan müşteri botu", async () => {
    const res = await POST(
      new Request("http://localhost/x", { method: "POST" }) as never,
      { params: Promise.resolve({}) } as never
    );
    expect(((await res.json()) as { url: string }).url).toContain("LeanCustomerBot");
  });

  it("sıradan müşteri için ops botu 403", async () => {
    const res = await call({ bot: "ops" });
    expect(res.status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("operator, admin ve partner için ops botu çalışır", async () => {
    for (const row of [
      { role: "operator", email: "k@example.com", isAffiliate: false },
      { role: "admin", email: "a@example.com", isAffiliate: false },
      { role: "user", email: "p@example.com", isAffiliate: true },
    ]) {
      mocks.findUnique.mockResolvedValue(row);
      const res = await call({ bot: "ops" });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { url: string }).url).toContain("https://t.me/LeanOpsBot?start=");
    }
    expect(mocks.update.mock.calls.at(-1)?.[0].data.telegramLinkBot).toBe("ops");
  });

  it("ops env'i eksikse ops için 400", async () => {
    mocks.findUnique.mockResolvedValue({ role: "operator", email: "k@example.com", isAffiliate: false });
    delete process.env.TELEGRAM_OPS_BOT_TOKEN;
    expect((await call({ bot: "ops" })).status).toBe(400);
  });

  it("geçersiz bot değeri 400", async () => {
    expect((await call({ bot: "hacker" })).status).toBe(400);
  });
});
