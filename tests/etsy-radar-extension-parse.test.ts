import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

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

describe("1688 content card loading", () => {
  afterEach(() => vi.useRealTimers());
  function setup(initialCount: number, grow?: (elapsed: number) => number, bottom = true) {
    vi.useFakeTimers();
    let cards = initialCount;
    let scrollY = 0;
    const sent: unknown[] = [];
    const document = { body: { scrollHeight: 1000 }, querySelector: () => null };
    const window = { innerHeight: 500, get scrollY() { return scrollY; }, scrollBy: () => { scrollY = bottom ? 500 : 0; }, scrollTo: () => {} };
    const parser = { parseSearch: () => Array.from({ length: cards }, () => ({})), isBlocked: () => false };
    const chrome = { runtime: { sendMessage: (m: unknown) => sent.push(m), onMessage: { addListener: (fn: (m: unknown) => void) => { listener = fn; } } } };
    let listener!: (m: unknown) => void;
    new Function("chrome", "window", "document", "location", "globalThis", readFileSync(new URL("../etsy-radar-extension/content.js", import.meta.url), "utf8"))(chrome, window, document, { href: "https://s.1688.com/" }, { Lean1688Parse: parser });
    const start = Date.now();
    listener({ type: "READ", job: { type: "match", source: "1688", id: "j", matchId: "m" } });
    const update = setInterval(() => { if (grow) cards = grow(Date.now() - start); }, 100);
    return { sent, update };
  }
  it("waits for late cards", async () => {
    const t = setup(7, (ms) => ms >= 9000 ? 44 : 7);
    await vi.advanceTimersByTimeAsync(28000);
    clearInterval(t.update);
    expect((t.sent.at(-1) as { result: { items: unknown[] } }).result.items).toHaveLength(44);
  });
  it("stops after 12 seconds unchanged at the bottom", async () => {
    const t = setup(7);
    await vi.advanceTimersByTimeAsync(20000);
    clearInterval(t.update);
    expect((t.sent.at(-1) as { result: { items: unknown[] } }).result.items).toHaveLength(7);
  });
  it("stops by the 45 second limit when not at the bottom", async () => {
    const t = setup(7, (ms) => 7 + Math.floor(ms / 5000), false);
    await vi.advanceTimersByTimeAsync(51000);
    clearInterval(t.update);
    expect((t.sent.at(-1) as { result: { items: unknown[] } }).result.items.length).toBeGreaterThan(14);
  });
});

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

describe("AliExpress review parser", () => {
  type Review = { rating: number | null; reviewCount: number; photoReviewCount: number | null } | null;
  const ctx: { LeanAliParse?: { parseReview(d: unknown): Review } } = {};
  new Function("globalThis", readFileSync(new URL("../etsy-radar-extension/parse-aliexpress.js", import.meta.url), "utf8"))(ctx);
  const node = (textContent: string, photo = false) => ({ textContent, querySelector: () => photo ? {} : null });
  const page = ({ rating = "", reviews = "", loaded = true, filters = [] as ReturnType<typeof node>[] }) => ({
    querySelector: (s: string) => s.startsWith("h1") ? (loaded ? node("x") : null) : s.includes("reviewer--reviews") ? (reviews ? node(reviews) : null) : rating ? node(rating) : null,
    querySelectorAll: () => filters,
  });
  const parse = (options: Parameters<typeof page>[0]) => ctx.LeanAliParse!.parseReview(page(options));

  it("reads rating, review count and photo review count", () => {
    expect(parse({ rating: " 5 . 0 ", reviews: "13 Yorum", filters: [node("Tümü (13)"), node("(4)", true)] })).toEqual({ rating: 5, reviewCount: 13, photoReviewCount: 4 });
    expect(parse({ rating: "4.7", reviews: "1.234 Yorum" })).toEqual({ rating: 4.7, reviewCount: 1234, photoReviewCount: null });
    expect(parse({ rating: "97", reviews: "1,234 Reviews" })).toEqual({ rating: null, reviewCount: 1234, photoReviewCount: null });
  });
  it("tells no reviews apart from a page that did not load", () => {
    expect(parse({})).toEqual({ rating: null, reviewCount: 0, photoReviewCount: 0 });
    expect(parse({ loaded: false })).toBeNull();
  });
});

describe("1688 parser", () => {
  type Parser = { parseSearch(d: unknown): { soldCount: number | null }[]; isBlocked(d: unknown): boolean };
  const ctx: { Lean1688Parse?: Parser } = {};
  new Function("globalThis", readFileSync(new URL("../etsy-radar-extension/parse-1688.js", import.meta.url), "utf8"))(ctx);
  const parser = ctx.Lean1688Parse!;
  const node = (textContent: string, src?: string) => ({ textContent, getAttribute: () => src ?? null });
  const card = (id: string, { price = "¥1.5", sold = ["分享再减7元", "5800+件"], image = "//cbu01.alicdn.com/img/a.jpg" } = {}) => ({
    getAttribute: () => `https://detail.1688.com/offer/${id}.html?x=1`,
    querySelector: (s: string) => s.includes("titleText") ? node("宠物三角巾") : s.includes("mainImg") ? node("", image) : s.includes("priceItem") ? node(price) : null,
    querySelectorAll: () => sold.map((value) => node(value)),
  });
  const page = (cards: unknown[], { body = "", hostname = "s.1688.com", pathname = "/selloffer/offer_search.htm" } = {}) =>
    ({ title: "1688", body: { innerText: body }, location: { hostname, pathname }, querySelector: () => null, querySelectorAll: () => cards });

  it("parses split price and image, keeps a bad field null and skips duplicates", () => {
    const first = card("773440147376");
    const bad = card("773440147377", { price: "¥ 面议", image: "https://evil.example/a.jpg", sold: [] });
    expect(parser.parseSearch(page([first, first, bad]))).toEqual([
      { productId: "773440147376", title: "宠物三角巾", imageUrl: "https://cbu01.alicdn.com/img/a.jpg", price: 1.5, currency: "CNY", soldCount: 5800 },
      { productId: "773440147377", title: "宠物三角巾", imageUrl: null, price: null, currency: null, soldCount: null },
    ]);
  });
  it.each([["5800+件", 5800], ["1.2万+件", 12000], ["全网4000+件", 4000], ["40.000'den fazla ürün", 40000], ["500+ ürün", 500], ["2万+件", 20000]])("reads sold count %s", (value, expected) => {
    expect(parser.parseSearch(page([card("773440147376", { sold: [value] })]))[0].soldCount).toBe(expected);
  });
  it("detects login and verification pages only", () => {
    expect(parser.isBlocked(page([], { hostname: "login.1688.com" }))).toBe(true);
    expect(parser.isBlocked(page([], { pathname: "/x/punish" }))).toBe(true);
    expect(parser.isBlocked(page([], { body: "请登录" }))).toBe(true);
    expect(parser.isBlocked(page([card("773440147376")], { body: "请登录" }))).toBe(false);
    expect(parser.isBlocked(page([]))).toBe(false);
  });
});

describe("Etsy radar background", () => {
  function setup(match: Record<string, string> | null, extra: object = {}) {
    const stored: Record<string, unknown> = { apiKey: "k" };
    const posted: unknown[] = [], sent: unknown[] = [], requested: string[] = [], opened: string[] = [];
    const tab = { id: 7, url: "https://tr.aliexpress.com/" };
    let onMessage!: (m: unknown, s: unknown, r: (x: unknown) => void) => void;
    let onAlarm!: (a: unknown) => Promise<void>;
    const chrome = {
      // Gerçek Chrome gibi: varsayılan nesnesi verilince yalnız o anahtarlar döner.
      storage: { local: { get: async (keys: string | Record<string, unknown>) => typeof keys === "string" ? { [keys]: stored[keys] } : Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, k in stored ? stored[k] : v])), set: async (v: object) => { Object.assign(stored, v); } }, onChanged: { addListener: () => {} } },
      tabs: { create: async () => ({ id: 7 }), get: async () => tab, update: async (_: number, v: { url: string }) => { opened.push(v.url); tab.url = v.url; }, sendMessage: (_: number, m: unknown) => { sent.push(m); } },
      alarms: { clear: async () => {}, create: () => {}, onAlarm: { addListener: (f: typeof onAlarm) => { onAlarm = f; } } },
      runtime: { onMessage: { addListener: (f: typeof onMessage) => { onMessage = f; } }, onStartup: { addListener: () => {} }, onInstalled: { addListener: () => {} } },
    };
    const fetch = async (url: string, init: { body?: string }) => { requested.push(url); if (init.body) posted.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ matches: match ? [match] : [], ...extra }) }; };
    new Function("chrome", "fetch", readFileSync(new URL("../etsy-radar-extension/background.js", import.meta.url), "utf8"))(chrome, fetch);
    const send = (m: unknown, s: unknown = {}) => new Promise((resolve) => onMessage(m, s, resolve));
    const ready = () => send({ type: "PAGE_READY" }, { tab: { id: 7 } });
    const alarm = () => onAlarm({ name: "lean-radar-next" });
    const timeout = () => { stored.waitingSince = Date.now() - 91000; return alarm(); };
    return { stored, posted, sent, requested, opened, tab, send, ready, alarm, timeout };
  }
  const match1688 = { id: "m2", query: "陶瓷 杯", source: "1688" };

  const queue = { reviews: [{ productId: "1005001" }], searches: [{ query: "mug", category: "c", subCategory: "s" }] };

  it("takes a match before a review and a review before a search", async () => {
    const first = setup({ id: "m1", query: "name necklace" }, queue);
    await first.send({ type: "START" });
    expect(first.stored.job).toMatchObject({ type: "match" });
    expect(first.requested[0]).toMatch(/\?sources=aliexpress,1688&reviews=1$/);
    const second = setup(null, queue);
    await second.send({ type: "START" });
    expect(second.stored.job).toMatchObject({ type: "review", productId: "1005001" });
    expect(second.opened).toEqual(["https://www.aliexpress.com/item/1005001.html"]);
  });
  it("reports a timed out review as failed", async () => {
    const t = setup(null, queue);
    await t.send({ type: "START" });
    await t.timeout();
    expect(t.posted).toEqual([{ type: "review", productId: "1005001", failed: true }]);
    expect(t.stored.job).toBeNull();
  });
  it("runs a match job in one remembered tab and fails it on timeout", async () => {
    const t = setup({ id: "m1", query: "name necklace" });
    await t.send({ type: "START" });
    await t.ready();
    expect(t.sent[0]).toMatchObject({ type: "READ", job: { type: "match", matchId: "m1", source: "aliexpress" } });
    await t.timeout();
    expect(t.posted).toEqual([{ type: "match", matchId: "m1", items: [] }]);
    expect(t.stored.job).toBeNull();
  });
  it("opens the 1688 search with encoded Chinese and passes the source to READ", async () => {
    const t = setup(match1688);
    await t.send({ type: "START" });
    await t.ready();
    expect(t.opened).toEqual([`https://s.1688.com/selloffer/offer_search.htm?keywords=${encodeURIComponent("陶瓷 杯")}&charset=utf8`]);
    expect(t.sent[0]).toMatchObject({ type: "READ", job: { source: "1688" } });
  });
  it("pauses only 1688 when it asks for login", async () => {
    const t = setup(match1688);
    await t.send({ type: "START" });
    await t.send({ type: "PAGE_RESULT", jobId: (t.stored.job as { id: string }).id, result: { blocked: true } }, { tab: { id: 7 } });
    expect(t.stored).toMatchObject({ running: true, skip1688: true, job: null });
    expect(t.posted).toEqual([]);
    t.requested.length = 0;
    await t.alarm();
    await new Promise((resolve) => setTimeout(resolve));
    expect(t.requested[0]).toMatch(/\?sources=aliexpress&reviews=1$/);
  });
  it("pauses instead of failing when the 1688 tab timed out on a login page", async () => {
    const t = setup(match1688);
    await t.send({ type: "START" });
    t.tab.url = "https://login.1688.com/member/signin.htm";
    await t.timeout();
    expect(t.stored).toMatchObject({ running: true, skip1688: true, job: null });
    expect(t.posted).toEqual([]);
  });
});
