import { describe, expect, it } from "vitest";
import { breakevenCpa, evaluateCampaign, shouldAutoPause, MIN_DECISION_SPEND_USD } from "@/lib/meta/optimizer";

// Başabaş CPA $20: reklam öncesi satış başı kâr (taban $20 ile çakışmasın diye net)
const B = 20;
const ev = (spendUsd: number, orders: number, clicks = 100, breakevenCpaUsd = B) =>
  evaluateCampaign({ spendUsd, orders, clicks, breakevenCpaUsd });

describe("evaluateCampaign", () => {
  it("keeps learning below the kill threshold", () => {
    expect(ev(10, 0)).toMatchObject({ verdict: "learning", shouldPause: false });
    expect(ev(25, 0)).toMatchObject({ verdict: "learning", shouldPause: false }); // < 1.5×20
  });

  it("kills a campaign that spent 1.5x breakeven with enough clicks and no sale", () => {
    expect(ev(30, 0)).toMatchObject({ verdict: "kill", shouldPause: true });
  });

  it("does not kill without enough clicks to judge", () => {
    expect(ev(30, 0, 10).shouldPause).toBe(false);
  });

  it("does not kill a thin-margin product before the absolute spend floor", () => {
    // başabaş $4 → 1.5× = $6, ama taban $20
    expect(ev(9, 0, 100, 4).shouldPause).toBe(false);
    expect(ev(MIN_DECISION_SPEND_USD, 0, 100, 4).shouldPause).toBe(true);
  });

  it("pauses when every sale loses money after enough spend", () => {
    expect(ev(48, 2)).toMatchObject({ verdict: "losing", shouldPause: true }); // $24/satış > $20
  });

  it("does not pause an unprofitable-looking campaign too early", () => {
    expect(ev(30, 1).shouldPause).toBe(false); // $30/satış ama harcama < 2×20
  });

  it("suggests scaling a clearly profitable campaign but never acts on it", () => {
    const r = ev(36, 3); // $12/satış ≤ %70 × 20
    expect(r).toMatchObject({ verdict: "winning", shouldPause: false });
    expect(r.note).toContain("%20");
  });

  it("is ok in the profitable-but-not-winning zone", () => {
    expect(ev(32, 2).verdict).toBe("ok");
  });

  it("stops any spend on a product that loses money before ads", () => {
    expect(ev(1, 0, 0, -2)).toMatchObject({ verdict: "kill", shouldPause: true });
    expect(ev(0, 0, 0, 0).shouldPause).toBe(false);
  });
});

describe("breakevenCpa", () => {
  it("matches the pricing fee model", () => {
    // 29.99 × 0.97 − 12 − 0.30 = 16.79
    expect(breakevenCpa(29.99, 12, { paymentFeeRate: 0.03, paymentFixedFeeUsd: 0.3 })).toBe(16.79);
  });
});

describe("shouldAutoPause", () => {
  const kill = ev(30, 0);
  const on = { autoStopEnabled: true, dataFresh: true, breakevenCpaUsd: B };

  it("pauses an active losing campaign when the guard is on and data is fresh", () => {
    expect(shouldAutoPause(kill, { status: "ACTIVE", spendUsd: 30, lossGuardSpendUsd: null }, on)).toBe(true);
  });

  it("never acts on stale order data, a disabled guard, or a paused campaign", () => {
    const c = { status: "ACTIVE", spendUsd: 30, lossGuardSpendUsd: null };
    expect(shouldAutoPause(kill, c, { ...on, dataFresh: false })).toBe(false);
    expect(shouldAutoPause(kill, c, { ...on, autoStopEnabled: false })).toBe(false);
    expect(shouldAutoPause(kill, { ...c, status: "PAUSED" }, on)).toBe(false);
  });

  it("respects a seller re-enable, then re-arms after another grace spend", () => {
    // korumayla $30'da durdu, satıcı yeniden açtı
    expect(shouldAutoPause(kill, { status: "ACTIVE", spendUsd: 40, lossGuardSpendUsd: 30 }, on)).toBe(false);
    expect(shouldAutoPause(kill, { status: "ACTIVE", spendUsd: 60, lossGuardSpendUsd: 30 }, on)).toBe(true);
  });
});
