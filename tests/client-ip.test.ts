import { describe, expect, it } from "vitest";
import { getClientIpFromHeaders } from "@/lib/rate-limit";
import { isCloudflareIp } from "@/lib/cloudflare-ip";

describe("getClientIpFromHeaders Cloudflare desteği", () => {
  it("Cloudflare olmadan x-forwarded-for son girişini döndürür", () => {
    expect(getClientIpFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }))).toBe("2.2.2.2");
  });

  it("Cloudflare arkasında geçerli cf-connecting-ip değerini döndürür", () => {
    expect(getClientIpFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 104.16.0.1", "cf-connecting-ip": "203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("Cloudflare dışından sahte cf-connecting-ip değerini yok sayar", () => {
    expect(getClientIpFromHeaders(new Headers({ "x-forwarded-for": "2.2.2.2", "cf-connecting-ip": "203.0.113.7" }))).toBe("2.2.2.2");
  });

  it("Cloudflare IP'sinde başlık yoksa veya bozuksa son girişi döndürür", () => {
    expect(getClientIpFromHeaders(new Headers({ "x-forwarded-for": "104.16.0.1" }))).toBe("104.16.0.1");
    expect(getClientIpFromHeaders(new Headers({ "x-forwarded-for": "104.16.0.1", "cf-connecting-ip": "invalid" }))).toBe("104.16.0.1");
  });

  it("hiç başlık yoksa unknown döndürür", () => {
    expect(getClientIpFromHeaders(new Headers())).toBe("unknown");
  });
});

describe("isCloudflareIp", () => {
  it.each([
    ["104.16.0.0", true],
    ["104.23.255.255", true],
    ["104.15.255.255", false],
    ["131.0.75.255", true],
    ["131.0.76.0", false],
    ["::ffff:104.16.0.0", true],
    ["::ffff:104.15.255.255", false],
    ["2001:db8::1", false],
    ["bad", false],
  ])("%s eşleşmesi %s olmalı", (ip, expected) => {
    expect(isCloudflareIp(ip)).toBe(expected);
  });
});
