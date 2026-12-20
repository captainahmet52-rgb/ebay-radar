import { describe, expect, it } from "vitest";
import "../order-bot/guards.js";

// Eklenti korumaları düz tarayıcı betiği: globalThis.LeanBotGuards'a yazar
type Guards = {
  DOMAINS: Record<string, string>;
  parseMarket(v: unknown): string | null;
  taskAllowed(task: Record<string, unknown>, market: string | null): { ok: true } | { ok: false; error: string };
  originMatches(origin: string, task: { domain?: string }): boolean;
  pageAsin(inputValue: string | null | undefined, pathname: string): string | null;
  asinMatches(page: string | null, wanted: string): boolean;
  quantityIsOne(v: unknown): boolean;
  parseTotal(text: string, currency: string): number | null;
  addressMatches(text: string, shipTo: { name: string; zip: string }, market: string): boolean;
  decideCertain(step: string, certain: boolean | undefined): boolean;
  makeOnceLock(): { tryAcquire(key: string): boolean };
};
const G = (globalThis as unknown as { LeanBotGuards: Guards }).LeanBotGuards;

describe("ülke + görev kontrolü", () => {
  it("yalnız US/UK", () => {
    expect(G.parseMarket("UK")).toBe("UK");
    expect(G.parseMarket("")).toBeNull();
    expect(G.parseMarket("DE")).toBeNull();
    expect(G.parseMarket(undefined)).toBeNull();
  });
  it("görev botun ülkesiyle + beklenen adresle eşleşmeli", () => {
    expect(G.taskAllowed({ market: "UK", domain: "https://www.amazon.co.uk" }, "UK").ok).toBe(true);
    expect(G.taskAllowed({ market: "US", domain: "https://www.amazon.com" }, "UK").ok).toBe(false);
    expect(G.taskAllowed({ market: "UK", domain: "https://www.amazon.com" }, "UK").ok).toBe(false);
    expect(G.taskAllowed({ market: "UK" }, "UK").ok).toBe(false); // domain yoksa US'ye düşmez
    expect(G.taskAllowed({ market: "UK", domain: "https://www.amazon.co.uk" }, null).ok).toBe(false);
  });
  it("sayfa origin'i görev adresi değilse false", () => {
    expect(G.originMatches("https://www.amazon.co.uk", { domain: "https://www.amazon.co.uk" })).toBe(true);
    expect(G.originMatches("https://www.amazon.com", { domain: "https://www.amazon.co.uk" })).toBe(false);
    expect(G.originMatches("https://www.amazon.com", {})).toBe(false);
  });
});

describe("yanlış ürün koruması", () => {
  it("input#ASIN değeri öncelikli, yoksa URL /dp/ASIN", () => {
    expect(G.pageAsin("b012345678", "/dp/B0AAAAAAAA")).toBe("B012345678");
    expect(G.pageAsin("", "/Some-Title/dp/B0AAAAAAAA/ref=x")).toBe("B0AAAAAAAA");
    expect(G.pageAsin(null, "/gp/product/B0BBBBBBBB")).toBe("B0BBBBBBBB");
    expect(G.pageAsin(null, "/s")).toBeNull();
  });
  it("ASIN farklı ya da okunamadı → alma", () => {
    expect(G.asinMatches("B012345678", "B012345678")).toBe(true);
    expect(G.asinMatches("B012345678", "b012345678")).toBe(true);
    expect(G.asinMatches("B0DIFFERENT", "B012345678")).toBe(false);
    expect(G.asinMatches(null, "B012345678")).toBe(false);
  });
  it("adet tam '1' olmalı", () => {
    expect(G.quantityIsOne("1")).toBe(true);
    expect(G.quantityIsOne(" 1 ")).toBe(true);
    for (const v of ["2", "", "10", null, undefined]) expect(G.quantityIsOne(v)).toBe(false);
  });
});

describe("toplam + para birimi", () => {
  it("görev para birimiyle uyuşan simgeyi okur", () => {
    expect(G.parseTotal("$1,234.56", "USD")).toBe(1234.56);
    expect(G.parseTotal("US$12.34", "USD")).toBe(12.34);
    expect(G.parseTotal("USD 12.34", "USD")).toBe(12.34);
    expect(G.parseTotal("£19.99", "GBP")).toBe(19.99);
    expect(G.parseTotal("GBP 19.99", "GBP")).toBe(19.99);
    expect(G.parseTotal("Order total: £19.99", "GBP")).toBe(19.99);
  });
  it("simge görev para biriminden farklıysa null (sipariş verilmez)", () => {
    expect(G.parseTotal("$19.99", "GBP")).toBeNull();
    expect(G.parseTotal("£19.99", "USD")).toBeNull();
    expect(G.parseTotal("€19.99", "USD")).toBeNull();
    expect(G.parseTotal("CDN$19.99", "USD")).toBeNull();
    expect(G.parseTotal("EUR 19.99", "GBP")).toBeNull();
    expect(G.parseTotal("19.99", "USD")).toBeNull();
    expect(G.parseTotal("", "USD")).toBeNull();
  });
});

describe("adres posta kodu (tam kod)", () => {
  const page = "Deliver to Ann Lee 1 High St London SW1A 1AA United Kingdom";
  it("UK: tam postcode boşluksuz karşılaştırılır; yalnız ilk 5 hane yetmez", () => {
    expect(G.addressMatches(page, { name: "Ann Lee", zip: "SW1A 1AA" }, "UK")).toBe(true);
    expect(G.addressMatches(page, { name: "Ann Lee", zip: "sw1a1aa" }, "UK")).toBe(true);
    expect(G.addressMatches(page, { name: "Ann Lee", zip: "SW1A 1AB" }, "UK")).toBe(false); // ilk 5 aynı, tamamı farklı
  });
  it("US: 5 hane (ZIP+4 verilse de ilk 5)", () => {
    const us = "Ship to Bob Ray 5 Main St Austin TX 78701";
    expect(G.addressMatches(us, { name: "Bob Ray", zip: "78701-1234" }, "US")).toBe(true);
    expect(G.addressMatches(us, { name: "Bob Ray", zip: "78702" }, "US")).toBe(false);
  });
  it("ad yoksa false", () => {
    expect(G.addressMatches(page, { name: "Someone Else", zip: "SW1A 1AA" }, "UK")).toBe(false);
  });
});

describe("kesinlik ve çift tıklama kilidi", () => {
  it("'Siparişi ver'e basıldıysa (placing/placed_wait) kesin=true bile belirsiz sayılır", () => {
    expect(G.decideCertain("placing", true)).toBe(false);
    expect(G.decideCertain("placed_wait", true)).toBe(false);
    expect(G.decideCertain("placing", undefined)).toBe(false);
  });
  it("basılmadıysa istenen kesinlik korunur; belirtilmediyse kesin", () => {
    expect(G.decideCertain("checkout", true)).toBe(true);
    expect(G.decideCertain("checkout", false)).toBe(false);
    expect(G.decideCertain("buy", undefined)).toBe(true);
  });
  it("kilit aynı siparişte yalnız bir kez alınır; farklı sipariş bağımsız", () => {
    const lock = G.makeOnceLock();
    expect(lock.tryAcquire("o1")).toBe(true);
    expect(lock.tryAcquire("o1")).toBe(false);
    expect(lock.tryAcquire("o2")).toBe(true);
  });
});
