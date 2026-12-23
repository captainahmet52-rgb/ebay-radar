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
