import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getOps = vi.fn();
const setOps = vi.fn();
const notifyExchangeRateStale = vi.fn();

vi.mock("@/lib/ops/settings", () => ({ getOps, setOps }));
vi.mock("@/lib/admin-notify", () => ({ notifyExchangeRateStale }));

const primary = "https://open.er-api.com/v6/latest/USD";
const backup = "https://api.frankfurter.dev/v1/latest?base=USD";
const liveRates = { GBP: 0.8, EUR: 0.9, CAD: 1.3, TRY: 40, AUD: 1.5 };
const response = (rates: Record<string, number>, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => ({ rates }) });

const freshModule = () => import("../src/lib/exchange-rate");

beforeEach(() => {
  vi.resetModules();
  getOps.mockReset().mockResolvedValue(null);
  setOps.mockReset().mockResolvedValue(undefined);
  notifyExchangeRateStale.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("exchange rates", () => {
  it("uses first source and persists it", async () => {
    const fetch = vi.fn().mockResolvedValue(response(liveRates)); vi.stubGlobal("fetch", fetch);
    const { convertCurrency } = await freshModule();
    expect(await convertCurrency(10, "USD", "TRY")).toBe(400);
    expect(fetch).toHaveBeenCalledWith(primary, expect.objectContaining({ signal: expect.anything() }));
    expect(setOps).toHaveBeenCalledWith("fx.usd", expect.objectContaining({ rates: expect.objectContaining({ USD: 1 }) }));
  });
  it("falls through to the second source and adds USD", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({}, false)).mockResolvedValueOnce(response(liveRates)); vi.stubGlobal("fetch", fetch);
    const { convertCurrency } = await freshModule();
    expect(await convertCurrency(10, "USD", "TRY")).toBe(400);
    expect(fetch).toHaveBeenLastCalledWith(backup, expect.anything());
  });
  it("rejects incomplete or zero rates and tries backup", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({ ...liveRates, TRY: 0 })).mockResolvedValueOnce(response(liveRates)));
    const { convertCurrency } = await freshModule();
    expect(await convertCurrency(10, "USD", "TRY")).toBe(400);
  });
  it("uses old stored rates and notifies once", async () => {
    getOps.mockResolvedValue({ rates: { ...liveRates, USD: 1, TRY: 30 }, fetchedAt: Date.now() - 30 * 3600000 });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const { convertCurrency } = await freshModule();
    expect(await convertCurrency(10, "USD", "TRY")).toBe(300);
    expect(await convertCurrency(10, "USD", "TRY")).toBe(300);
    expect(notifyExchangeRateStale).toHaveBeenCalledTimes(1);
  });
  it("rejects without real rates and preserves same-currency shortcut", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("down")); vi.stubGlobal("fetch", fetch);
    const { convertCurrency } = await freshModule();
    await expect(convertCurrency(10, "USD", "TRY")).rejects.toThrow("Döviz kuru alınamadı");
    expect(await convertCurrency(10, "USD", "USD")).toBe(10);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("does not fail conversion when persistence fails", async () => {
    setOps.mockRejectedValue(new Error("storage"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(liveRates)));
    const { convertCurrency } = await freshModule();
    expect(await convertCurrency(10, "USD", "TRY")).toBe(400);
  });
  it("backs off for five minutes, then fetches again", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockRejectedValueOnce(new Error("down")).mockRejectedValueOnce(new Error("down")).mockResolvedValue(response(liveRates)); vi.stubGlobal("fetch", fetch);
    const { convertCurrency } = await freshModule();
    await expect(convertCurrency(1, "USD", "TRY")).rejects.toThrow();
    expect(await convertCurrency(1, "USD", "TRY").catch(() => 0)).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(await convertCurrency(1, "USD", "TRY")).toBe(40);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
