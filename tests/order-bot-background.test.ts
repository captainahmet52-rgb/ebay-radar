import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Arka plan betiğini sahte chrome ile çalıştırır (gerçek Amazon/panel YOK).
type Msg = Record<string, unknown>;
type Call = { url: string; method: string; body: Record<string, unknown> | null };

function load(settings: Record<string, unknown> | null, claimTask: Record<string, unknown> | null = null) {
  const store: Record<string, unknown> = {};
  if (settings) store.bot_settings = settings;
  const calls: Call[] = [];
  let onMessage: (m: Msg, s: unknown, r: (x: unknown) => void) => boolean | void = () => {};
  const tabsCreate = vi.fn(async () => ({ id: 7 }));
  const chrome = {
    runtime: {
      getManifest: () => ({ version: "1.3.0" }),
      getURL: (p: string) => p,
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener: (fn: typeof onMessage) => (onMessage = fn) },
    },
    storage: {
      local: {
        get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]])),
        set: async (o: Record<string, unknown>) => void Object.assign(store, o),
        remove: async (k: string) => void delete store[k],
      },
    },
    alarms: { create() {}, onAlarm: { addListener() {} } },
    tabs: { create: tabsCreate, remove: vi.fn(async () => {}), update: vi.fn(), onRemoved: { addListener() {} }, onUpdated: { addListener() {}, removeListener() {} } },
    notifications: { create: () => Promise.resolve() },
    scripting: {},
  };
  const ctx = vm.createContext({
    chrome,
    console,
    setTimeout,
    clearTimeout,
    URL,
    fetch: async (url: string, init: { method?: string; body?: string } = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, method: init.method || "GET", body });
      const json = url.endsWith("/claim") ? { ok: true, task: claimTask } : { ok: true };
      return { ok: true, status: 200, json: async () => json };
    },
    importScripts: (f: string) => vm.runInContext(readFileSync(`order-bot/${f}`, "utf8"), ctx),
  });
  vm.runInContext(readFileSync("order-bot/background.js", "utf8"), ctx);
  const send = (msg: Msg, tabId = 7) => new Promise<Record<string, unknown>>((res) => onMessage(msg, { tab: { id: tabId } }, res as (x: unknown) => void));
  return { store, calls, send, tabsCreate };
}

const base = { apiBase: "https://panel.test", token: "lean_ext_abcdefghijklmnopqrstuvwxyz", enabled: true };
const ukTask = {
  orderId: "o1", asin: "B012345678", title: "T", market: "UK", domain: "https://www.amazon.co.uk", currency: "GBP", limitLocal: 20, zips: [],
  shipTo: { name: "Ann Lee", line1: "1 High St", line2: null, city: "London", state: null, zip: "SW1A 1AA", country: "GB", phone: null },
};

beforeEach(() => vi.clearAllMocks());

describe("ülke seçilmemiş bot", () => {
  it("hiçbir şey yapmaz: nabız yok, claim yok", async () => {
    const bot = load({ ...base });
    await bot.send({ action: "BOT_TICK_NOW" });
    expect(bot.calls).toHaveLength(0);
  });
  it("geçersiz ülke de sayılmaz", async () => {
    const bot = load({ ...base, market: "DE" });
    await bot.send({ action: "BOT_TICK_NOW" });
    expect(bot.calls).toHaveLength(0);
  });
});

describe("ülkeli bot", () => {
  it("nabız ve claim isteklerinde ülke gider", async () => {
    const bot = load({ ...base, market: "UK" });
    await bot.send({ action: "BOT_TICK_NOW" });
    expect(bot.calls.map((c) => c.url.split("/api/order-bot/")[1])).toEqual(["heartbeat", "claim"]);
    for (const c of bot.calls) expect(c.body).toMatchObject({ market: "UK" });
  });
  it("kendi ülkesinin görevinde Amazon'un o ülke adresini açar", async () => {
    const bot = load({ ...base, market: "UK" }, ukTask);
    await bot.send({ action: "BOT_TICK_NOW" });
    expect(bot.tabsCreate).toHaveBeenCalledWith({ url: "https://www.amazon.co.uk/a/addresses/add?ref=la_bot", active: true });
    expect((bot.store.bot_task as Msg).market).toBe("UK");
  });
  it("başka ülkenin görevi gelirse Amazon AÇILMAZ, kesin 'verilemedi' bildirilir", async () => {
    const bot = load({ ...base, market: "UK" }, { ...ukTask, market: "US", domain: "https://www.amazon.com" });
    await bot.send({ action: "BOT_TICK_NOW" });
    expect(bot.tabsCreate).not.toHaveBeenCalled();
    expect(bot.store.bot_task).toBeUndefined();
    const failed = bot.calls.find((c) => c.url.endsWith("/orders/o1"));
    expect(failed?.body).toMatchObject({ action: "failed", certain: true, market: "US" });
  });
  it("görev adresi beklenen Amazon değilse de açılmaz (US'ye düşme yok)", async () => {
    const bot = load({ ...base, market: "UK" }, { ...ukTask, domain: undefined });
    await bot.send({ action: "BOT_TICK_NOW" });
    expect(bot.tabsCreate).not.toHaveBeenCalled();
  });
});

describe("ödeme sayfası kilidi ve belirsizlik", () => {
  const withTask = async (step = "checkout") => {
    const bot = load({ ...base, market: "UK" });
    bot.store.bot_task = { ...ukTask, tabId: 7, step, startedAt: 1, zips: [], zipIndex: 0 };
    return bot;
  };
  it("aynı anda gelen iki ödeme kopyasından yalnız biri kilidi alır", async () => {
    const bot = await withTask();
    const [a, b] = await Promise.all([bot.send({ action: "BOT_LOCK_CHECKOUT" }), bot.send({ action: "BOT_LOCK_CHECKOUT" })]);
    expect([a.acquired, b.acquired].sort()).toEqual([false, true]);
    const again = await bot.send({ action: "BOT_LOCK_CHECKOUT" });
    expect(again.acquired).toBe(false);
  });
  it("görevi olmayan sekme kilit alamaz", async () => {
    const bot = await withTask();
    expect((await bot.send({ action: "BOT_LOCK_CHECKOUT" }, 99)).ok).toBe(false);
  });
  it("'Siparişi ver'e basıldıktan sonra kesin=true gelse bile panele certain:false gider", async () => {
    const bot = await withTask("placing");
    await bot.send({ action: "BOT_FINISH_TASK", result: { ok: false, error: "x", certain: true } });
    expect(bot.calls.find((c) => c.url.endsWith("/orders/o1"))?.body).toMatchObject({ action: "failed", certain: false, market: "UK" });
  });
  it("basılmadıysa certain:true korunur", async () => {
    const bot = await withTask("checkout");
    await bot.send({ action: "BOT_FINISH_TASK", result: { ok: false, error: "x", certain: true } });
    expect(bot.calls.find((c) => c.url.endsWith("/orders/o1"))?.body).toMatchObject({ certain: true });
  });
  it("görev kaydı güncellenemezse (görev yok) ok:false döner — içerik betiği tıklamaz", async () => {
    const bot = load({ ...base, market: "UK" });
    expect((await bot.send({ action: "BOT_UPDATE_TASK", patch: { step: "placing" } })).ok).toBe(false);
  });
  it("şarj isteği görevin ülkesiyle gider", async () => {
    const bot = await withTask();
    await bot.send({ action: "BOT_CHARGE", totalLocal: 12.5, zipUsed: null });
    expect(bot.calls.find((c) => c.url.endsWith("/orders/o1"))?.body).toMatchObject({ action: "charge", market: "UK" });
  });
});

describe("kaynak kontrolü", () => {
  const src = readFileSync("order-bot/background.js", "utf8");
  it("tarama ve avda iki ülkeyi gezen döngü kalmadı; US'ye düşme yok", () => {
    expect(src).not.toMatch(/Object\.keys\(DOMAINS\)/);
    expect(src).not.toMatch(/DOMAINS\.US/);
  });
});
