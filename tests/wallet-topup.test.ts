import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MIN_TOPUP_USD,
  MAX_TOPUP_USD,
  validateTopUpAmount,
  getTopUpProvider,
  transactionTypeLabel,
} from "@/lib/payments/topup";

describe("validateTopUpAmount", () => {
  it("rejects amounts below the minimum", () => {
    const r = validateTopUpAmount(9.99);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("En az $10");
  });

  it("accepts exactly the minimum", () => {
    expect(validateTopUpAmount(MIN_TOPUP_USD)).toEqual({ ok: true, amountUsd: 10 });
  });

  it("accepts up to 2 decimals and rejects more", () => {
    expect(validateTopUpAmount(10.5).ok).toBe(true);
    expect(validateTopUpAmount(12.34).ok).toBe(true);
    expect(validateTopUpAmount(10.1).ok).toBe(true);
    expect(validateTopUpAmount(10.555).ok).toBe(false);
  });

  it("rejects NaN, Infinity and non-numbers", () => {
    expect(validateTopUpAmount(NaN).ok).toBe(false);
    expect(validateTopUpAmount(Infinity).ok).toBe(false);
    expect(validateTopUpAmount("25").ok).toBe(false);
    expect(validateTopUpAmount(undefined).ok).toBe(false);
    expect(validateTopUpAmount(null).ok).toBe(false);
  });

  it("rejects zero and negatives", () => {
    expect(validateTopUpAmount(0).ok).toBe(false);
    expect(validateTopUpAmount(-50).ok).toBe(false);
  });

  it("accepts the maximum and rejects above it", () => {
    expect(validateTopUpAmount(MAX_TOPUP_USD).ok).toBe(true);
    const r = validateTopUpAmount(MAX_TOPUP_USD + 0.01);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("en fazla");
  });
});

describe("getTopUpProvider", () => {
  it("returns null while no payment provider is wired", () => {
    expect(getTopUpProvider()).toBeNull();
  });
});

describe("transactionTypeLabel", () => {
  it("labels known and unknown types in Turkish", () => {
    expect(transactionTypeLabel("topup", 25)).toBe("Yükleme");
    expect(transactionTypeLabel("refund", 3)).toBe("İade");
    expect(transactionTypeLabel("adjustment", -5)).toBe("Düzeltme");
    expect(transactionTypeLabel("order_purchase", -20)).toContain("Harcama");
    expect(transactionTypeLabel("yeni_tur", -1)).toBe("Harcama · yeni_tur");
    expect(transactionTypeLabel("yeni_tur", 1)).toBe("yeni_tur");
  });
});

// ─── POST /api/wallet/topup ──────────────────────────────────────────────────
const rateLimitAsync = vi.fn();
vi.mock("@/lib/rate-limit", () => ({ rateLimitAsync: (...a: unknown[]) => rateLimitAsync(...a) }));
vi.mock("@/lib/api-helpers", () => ({
  requireAuth:
    (handler: (req: Request, ctx: unknown) => Promise<Response>) =>
    (req: Request) =>
      handler(req, { userId: "user-1", plan: "free", params: Promise.resolve({}) }),
}));

function jsonReq(body: unknown): Request {
  return new Request("http://localhost/api/wallet/topup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/wallet/topup", () => {
  beforeEach(() => {
    rateLimitAsync.mockReset();
    rateLimitAsync.mockResolvedValue({ allowed: true, remaining: 9, retryAfterSeconds: 0 });
  });

  async function call(body: unknown) {
    const { POST } = await import("@/app/api/wallet/topup/route");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (POST as any)(jsonReq(body), { params: Promise.resolve({}) }) as Promise<Response>;
  }

  it("returns 503 NO_PROVIDER for a valid amount when no provider is configured", async () => {
    const res = await call({ amountUsd: 25 });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Ödeme sistemi henüz bağlı değil", code: "NO_PROVIDER" });
  });

  it("returns 400 INVALID_AMOUNT before checking the provider", async () => {
    const res = await call({ amountUsd: 5 });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_AMOUNT");
  });

  it("returns 400 for a missing body amount", async () => {
    const res = await call({});
    expect(res.status).toBe(400);
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    rateLimitAsync.mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 42 });
    const res = await call({ amountUsd: 25 });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
  });
});
