import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../etsy-radar-extension/parse.js", import.meta.url), "utf8");
const context: { LeanEtsyParse?: Record<string, (...args: never[]) => unknown> } = {};
new Function("globalThis", source)(context);
const parse = context.LeanEtsyParse!;
function element(tag: string, attrs: Record<string, string> = {}, children: FakeElement[] = [], content = ""): FakeElement {
  return { tagName: tag, attrs, children, textContent: content, innerText: content, getAttribute(name) { return this.attrs[name] ?? null; }, querySelector(selector) { return find(this, selector); }, querySelectorAll(selector) { return all(this, selector); } };
}
type FakeElement = { tagName: string; attrs: Record<string, string>; children: FakeElement[]; textContent: string; innerText: string; getAttribute(name: string): string | null; querySelector(selector: string): FakeElement | null; querySelectorAll(selector: string): FakeElement[] };
function matches(e: FakeElement, selector: string): boolean { return selector.split(",").some((s) => { s = s.trim(); if (s.startsWith(".")) return (e.attrs.class || "").split(" ").includes(s.slice(1)); if (s.startsWith("[")) { const m = s.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/); return !!m && e.attrs[m[1]] !== undefined && (!m[2] || e.attrs[m[1]] === m[2]); } return e.tagName.toLowerCase() === s.toLowerCase(); }); }
function all(root: FakeElement, selector: string): FakeElement[] { return root.children.flatMap((child) => [...(matches(child, selector) ? [child] : []), ...all(child, selector)]); }
function find(root: FakeElement, selector: string): FakeElement | null { return all(root, selector)[0] || null; }
function doc(body: FakeElement, title = "Etsy"): { body: FakeElement; title: string; querySelector: FakeElement["querySelector"]; querySelectorAll: FakeElement["querySelectorAll"] } { return { body, title, querySelector: (s) => find(body, s), querySelectorAll: (s) => all(body, s) }; }
const run = (fn: string, arg: unknown) => (parse[fn] as (x: unknown) => unknown)(arg);

describe("Etsy radar parser", () => {
  it("parses normal and ad cards, skips digital cards, and handles thousands", () => {
    const card = (id: string, seller: string, extra = "") => element("article", { class: "v2-listing-card", "data-listing-id": id }, [element("h3", {}, [], "Handmade item"), element("span", { class: "currency-value" }, [], "1,055.19"), element("span", { class: "currency-symbol" }, [], "US$"), element("div", { "data-seller-name-container": "" }, [], seller), element("clg-static-review-stars", { rating: "4.6", "review-count-text": "(3.9k)" }), element("img", { src: "https://i.etsystatic.com/x.jpg" })], extra);
    const result = run("parseSearch", doc(element("body", {}, [card("1", "By ShopOne\nFrom shop ShopOne", "Bestseller"), card("2", "Ad・By ShopTwo\nAd from shop ShopTwo"), card("3", "By DigitalShop", "Digital download")])) as never) as { length: number; [n: number]: { price: number; currency: string; isAd: boolean } };
    expect(result.length).toBe(2); expect(result[0].price).toBe(1055.19); expect(result[0].currency).toBe("USD"); expect(result[1].isAd).toBe(true); expect(result[0]).toMatchObject({ rating: 4.6, reviewCount: 3900, shopName: "ShopOne", bestseller: true });
  });
  it("parses shop details and tolerates broken JSON-LD", () => {
    const body = element("body", {}, [element("script", { type: "application/ld+json" }, [], "{") , element("span", {}, [], "13490 Sales"), element("p", {}, [], "On Etsy since 2018")], "13490 Sales\nOn Etsy since 2018");
    expect(run("parseShop", doc(body))).toEqual({ totalSales: 13490, rating: null, reviewCount: null, location: null, openedYear: 2018 });
  });
  it("detects an access challenge", () => { const body = element("body", {}, [], "Verify you are human"); expect(run("isBlocked", doc(body))).toBe(true); });
  it("parses localized money and compact counts", () => { expect(run("parseMoney", "1.055,19")).toBe(1055.19); expect(run("parseCount", "3.9k")).toBe(3900); });
});

describe("AliExpress parser", () => {
  const ali: { LeanAliParse?: { parseSearch(d: unknown): unknown[]; isBlocked(d: unknown): boolean } } = {};
  new Function("globalThis", readFileSync(new URL("../etsy-radar-extension/parse-aliexpress.js", import.meta.url), "utf8"))(ali);
  const tag = (name: string, content: string, children: FakeElement[] = []) => element(name, {}, children, content);
  // Sahte DOM yalnız tek seçici biliyor; "*" ve a[href*=...] burada eklenir.
  const card = (href: string, children: FakeElement[]) => {
    const a = element("a", { href }, children);
    const walk = (e: FakeElement): FakeElement[] => e.children.flatMap((c) => [c, ...walk(c)]);
    const query = a.querySelectorAll.bind(a);
    a.querySelectorAll = (s) => s === "*" ? walk(a) : query(s);
    return a;
  };
  const page = (cards: FakeElement[], title = "Wholesale", body = "") => ({ title, body: element("body", {}, [], body), location: { pathname: "/w/x.html", hostname: "www.aliexpress.com" }, querySelector: () => null, querySelectorAll: (s: string) => s.startsWith("a[") || s.startsWith("a.") ? cards : [] });

  it("parses split prices, sold counts and skips duplicates", () => {
    const first = card("//www.aliexpress.com/item/1005001.html?x=1", [
      tag("h3", "Name necklace"), element("img", { src: "//ae01.alicdn.com/kf/a.jpg" }),
      tag("div", "₺1.366,28", [tag("span", "₺"), tag("span", "1.366"), tag("span", ",28")]),
      tag("span", "₺2.000,00"), tag("span", "1.000+ satıldı"),
    ]);
    const second = card("/item/1005002.html", [tag("h3", "Ring"), tag("div", "US $5.99"), tag("span", "1.5K+ sold")]);
    expect(ali.LeanAliParse!.parseSearch(page([first, first, second]))).toEqual([
      { productId: "1005001", title: "Name necklace", imageUrl: "https://ae01.alicdn.com/kf/a.jpg", price: 1366.28, currency: "TRY", soldCount: 1000 },
      { productId: "1005002", title: "Ring", imageUrl: null, price: 5.99, currency: "USD", soldCount: 1500 },
    ]);
  });
  it("detects a blocked page", () => {
    expect(ali.LeanAliParse!.isBlocked(page([], "Captcha Interception"))).toBe(true);
    expect(ali.LeanAliParse!.isBlocked(page([], "x", "Please slide to verify"))).toBe(true);
    expect(ali.LeanAliParse!.isBlocked(page([card("/item/1005001.html", [])], "x", "captcha"))).toBe(false);
  });
});

describe("Etsy radar background", () => {
  it("runs a match job in one remembered tab and fails it on timeout", async () => {
    const stored: Record<string, unknown> = { apiKey: "k" };
    const posted: unknown[] = [], sent: unknown[] = [];
    let onMessage!: (m: unknown, s: unknown, r: (x: unknown) => void) => void;
    let onAlarm!: (a: unknown) => Promise<void>;
    const chrome = {
      // Gerçek Chrome gibi: varsayılan nesnesi verilince yalnız o anahtarlar döner.
      storage: { local: { get: async (keys: string | Record<string, unknown>) => typeof keys === "string" ? { [keys]: stored[keys] } : Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, k in stored ? stored[k] : v])), set: async (v: object) => { Object.assign(stored, v); } }, onChanged: { addListener: () => {} } },
      tabs: { create: async () => ({ id: 7 }), get: async () => ({ id: 7, url: "https://tr.aliexpress.com/" }), update: async () => {}, sendMessage: (_: number, m: unknown) => { sent.push(m); } },
      alarms: { clear: async () => {}, create: () => {}, onAlarm: { addListener: (f: typeof onAlarm) => { onAlarm = f; } } },
      runtime: { onMessage: { addListener: (f: typeof onMessage) => { onMessage = f; } }, onStartup: { addListener: () => {} }, onInstalled: { addListener: () => {} } },
    };
    const fetch = async (_: string, init: { body?: string }) => { if (init.body) posted.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ matches: [{ id: "m1", query: "name necklace" }] }) }; };
    new Function("chrome", "fetch", readFileSync(new URL("../etsy-radar-extension/background.js", import.meta.url), "utf8"))(chrome, fetch);
    const send = (m: unknown, s: unknown = {}) => new Promise((resolve) => onMessage(m, s, resolve));
    await send({ type: "START" });
    await send({ type: "PAGE_READY" }, { tab: { id: 7 } });
    expect(sent[0]).toMatchObject({ type: "READ", job: { type: "match", matchId: "m1" } });
    stored.waitingSince = Date.now() - 91000;
    await onAlarm({ name: "lean-radar-next" });
    expect(posted).toEqual([{ type: "match", matchId: "m1", items: [] }]);
    expect(stored.job).toBeNull();
  });
});
