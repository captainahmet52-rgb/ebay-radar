import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

type Dict = Record<string, unknown>;
type Alarm = { when?: number; periodInMinutes?: number };
type Store = Dict & { running?: boolean; apiKey?: string; day?: string; lastError?: string; lastOkAt?: number; job?: { type?: string } | null };
type Msg = Dict;
function load(fetchImpl: (_url: string, init: { signal?: AbortSignal }) => Promise<Dict>, extra: Dict = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const store: Store = { running: true, apiKey: "test-key", day: today, ...extra };
  const alarms = new Map<string, Alarm>();
  let onAlarm: (_alarm: { name: string }) => void | Promise<void> = () => {};
  let onMessage: (msg: Msg, sender: { tab: { id: number } }, respond: (v: unknown) => void) => boolean = () => false;
  const tabsUpdate = vi.fn(async (_id: number) => ({ id: _id }));
  const tabsCreate = vi.fn(async (info: { url?: string }) => ({ id: 12, url: info.url }));
  const chrome = {
    storage: { local: {
    get: async (key: string | string[] | Dict) => typeof key === "object" && !Array.isArray(key) ? { ...key, ...store } : Array.isArray(key) ? Object.fromEntries(key.filter((k) => k in store).map((k) => [k, store[k]])) : ({ [key]: store[key] }),
      set: async (v: Dict) => Object.assign(store, v),
    }, onChanged: { addListener() {} } },
    alarms: { create: (name: string, info: Alarm) => alarms.set(name, info), clear: async (name: string) => alarms.delete(name), onAlarm: { addListener: (fn: (_alarm: { name: string }) => void | Promise<void>) => { onAlarm = fn; } } },
    tabs: { get: async (id: number) => ({ id, url: "https://www.etsy.com/" }), create: tabsCreate, update: tabsUpdate, sendMessage: vi.fn() },
    runtime: { onMessage: { addListener: (fn: (msg: Msg, sender: { tab: { id: number } }, respond: (v: unknown) => void) => boolean) => { onMessage = fn; } }, onStartup: { addListener() {} }, onInstalled: { addListener() {} } },
    action: { setBadgeBackgroundColor() {}, setBadgeText() {} },
  };
  const ctx = vm.createContext({ chrome, fetch: fetchImpl, AbortSignal, crypto: { randomUUID: () => "job-1" }, URL, Date, Math, console, setTimeout, clearTimeout });
  vm.runInContext(readFileSync("etsy-radar-extension/background.js", "utf8"), ctx);
  const fire = async () => { const alarm = alarms.get("lean-radar-next"); if (alarm && alarm.periodInMinutes == null) alarms.delete("lean-radar-next"); await onAlarm({ name: "lean-radar-next" }); await new Promise((resolve) => setTimeout(resolve, 0)); };
  const send = (msg: Msg, tabId = 12) => new Promise<unknown>((resolve) => onMessage(msg, { tab: { id: tabId } }, resolve));
  return { store, alarms, fire, send, tabsUpdate };
}

const ok = (body: Dict) => Promise.resolve({ ok: true, status: 200, json: async () => body });

describe("etsy radar extension alarms", () => {
  it("keeps the periodic alarm while a fetch hangs and passes an AbortSignal", async () => {
    let signal: AbortSignal | undefined;
    const ext = load((_url, init) => { signal = init.signal; return new Promise(() => {}); });
    const started = ext.send({ type: "START" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ext.alarms.get("lean-radar-next")?.periodInMinutes).toBe(2);
    expect(signal).toBeInstanceOf(AbortSignal);
    await ext.fire();
    expect(ext.alarms.get("lean-radar-next")?.periodInMinutes).toBe(2);
    void started;
  });

  it("retries after a fetch rejection", async () => {
    let calls = 0;
    const ext = load(async () => { if (++calls === 1) throw new Error("offline"); return ok({ searches: [{ query: "gnome" }], shops: [], matches: [], reviews: [] }); });
    await ext.fire();
    expect(ext.store.lastError).toBeTruthy();
    expect(ext.alarms.get("lean-radar-next")?.periodInMinutes).toBe(2);
    expect(ext.alarms.has("lean-radar-next")).toBe(true);
    await ext.fire();
    expect(ext.store.job).toMatchObject({ type: "search" });
    expect(ext.tabsUpdate).toHaveBeenCalled();
  });

  it("clears the alarm on STOP and does not fetch on a later fire", async () => {
    const fetcher = vi.fn(async () => ok({ searches: [], shops: [], matches: [], reviews: [] }));
    const ext = load(fetcher);
    ext.alarms.set("lean-radar-next", { when: Date.now() + 1 });
    await ext.send({ type: "STOP" });
    expect(ext.alarms.has("lean-radar-next")).toBe(false);
    await ext.fire();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("accepts a matching PAGE_RESULT for a running search", async () => {
    const ext = load(async () => ok({ saved: 1 }), { tabId: 12, job: { id: "job-1", type: "search", query: "gnome" }, pageCount: 0, searchesToday: 0, listingsToday: 0 });
    await ext.send({ type: "PAGE_RESULT", jobId: "job-1", result: { listings: [{ title: "One" }] } });
    expect(ext.store.lastError).toBe("");
    expect(ext.store.lastOkAt).toBeGreaterThan(0);
    expect(ext.store.job).toBeNull();
  });
});
