import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTINUE_TEXT_RE_SOURCE, detectVerificationKind, HUMAN_TEXT_RE_SOURCE, type PageSnapshot } from "@/lib/scanner/captcha-detect";

const empty: PageSnapshot = { oldCaptcha: false, hasSearchBox: false, hasMainContent: false, captchaElement: false, wafSource: false, wafGlobal: false, text: "" };
const snap = (p: Partial<PageSnapshot>): PageSnapshot => ({ ...empty, ...p });

describe("detectVerificationKind", () => {
  it("eski captcha formu → captcha", () => {
    expect(detectVerificationKind(snap({ oldCaptcha: true, text: "Enter the characters you see below" }))).toBe("captcha");
  });
  it("yeni AWS WAF sayfası (captcha-container) → captcha", () => {
    expect(detectVerificationKind(snap({ captchaElement: true, text: "Let's confirm you are human" }))).toBe("captcha");
  });
  it("yalnız awswaf iframe/script kaynağı → captcha", () => {
    expect(detectVerificationKind(snap({ wafSource: true }))).toBe("captcha");
  });
  it("AwsWafCaptcha global'i → captcha", () => {
    expect(detectVerificationKind(snap({ wafGlobal: true }))).toBe("captcha");
  });
  it("öğe yok ama sayfa metni 'I am human' ve arama kutusu yok → captcha", () => {
    expect(detectVerificationKind(snap({ text: "Let's confirm you are human. I am human" }))).toBe("captcha");
  });
  it("metin eşleşir ama arama kutusu var → captcha değil", () => {
    expect(detectVerificationKind(snap({ hasSearchBox: true, text: "are you a robot?" }))).toBeNull();
  });
  it("normal ürün sayfası (captcha adlı gizli öğe/awswaf betiği olsa bile) → null", () => {
    expect(detectVerificationKind(snap({ hasMainContent: true, hasSearchBox: true, captchaElement: true, wafSource: true, text: "Add to Cart. Are you a robot? review" }))).toBeNull();
  });
  it("arama sonuç sayfası → null", () => {
    expect(detectVerificationKind(snap({ hasMainContent: true, hasSearchBox: true, text: "1-16 of over 1,000 results for headphones" }))).toBeNull();
  });
  it("uzun normal metin 'i am human' içerse bile (içerik yok) → null", () => {
    expect(detectVerificationKind(snap({ text: "x".repeat(5000) + " i am human" }))).toBeNull();
  });
  it("boş sayfa → null", () => {
    expect(detectVerificationKind(empty)).toBeNull();
  });
  it("alışverişe devam et ara sayfası → continue; normal sayfada değil", () => {
    expect(detectVerificationKind(snap({ text: "Click the button below to continue shopping" }))).toBe("continue");
    expect(detectVerificationKind(snap({ hasMainContent: true, text: "Click the button below to continue shopping" }))).toBeNull();
  });
});

describe("eklenti kopyası ile senkron", () => {
  const js = readFileSync("scanner-extension/lean-shared.js", "utf8");
  it("lean-shared.js aynı düzenli ifadeleri taşır", () => {
    expect(js).toContain(`/${HUMAN_TEXT_RE_SOURCE}/i`);
    expect(js).toContain(`/${CONTINUE_TEXT_RE_SOURCE}/i`);
  });
  it("eklenti hiçbir şeye tıklamaz / form göndermez", () => {
    expect(js).not.toMatch(/\.click\(|\.submit\(|dispatchEvent\(/);
  });
});
