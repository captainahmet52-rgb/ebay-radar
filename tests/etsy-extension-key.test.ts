import { describe, expect, it } from "vitest";
import {
  bearerKey,
  extensionKeyHint,
  generateExtensionKey,
  hashExtensionKey,
  isOlderVersion,
  isWellFormedKey,
} from "@/lib/etsy/extension-key-core";

describe("eklenti anahtarı", () => {
  it("üretilen anahtar biçime uyar ve her seferinde farklıdır", () => {
    const a = generateExtensionKey();
    const b = generateExtensionKey();
    expect(isWellFormedKey(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  it("bozuk anahtarları reddeder", () => {
    expect(isWellFormedKey("")).toBe(false);
    expect(isWellFormedKey(null)).toBe(false);
    expect(isWellFormedKey("lak_kisa")).toBe(false);
    expect(isWellFormedKey("xyz_" + "a".repeat(32))).toBe(false);
    expect(isWellFormedKey("lak_" + "a".repeat(31) + "!")).toBe(false);
  });

  it("özet sabit ve anahtarın kendisini içermez", () => {
    const k = generateExtensionKey();
    expect(hashExtensionKey(k)).toBe(hashExtensionKey(k));
    expect(hashExtensionKey(k)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashExtensionKey(k)).not.toContain(k.slice(4));
  });

  it("ipucu son 4 karakterdir", () => {
    const k = generateExtensionKey();
    expect(extensionKeyHint(k)).toBe(k.slice(-4));
  });

  it("Bearer başlığını okur, bozuğunu yok sayar", () => {
    const k = generateExtensionKey();
    expect(bearerKey(new Headers({ Authorization: `Bearer ${k}` }))).toBe(k);
    expect(bearerKey(new Headers({ Authorization: `bearer ${k}` }))).toBe(k);
    expect(bearerKey(new Headers({ Authorization: k }))).toBeNull();
    expect(bearerKey(new Headers({ Authorization: "Bearer lak_kisa" }))).toBeNull();
    expect(bearerKey(new Headers())).toBeNull();
  });
});

describe("isOlderVersion", () => {
  it("sürümleri sayı olarak karşılaştırır", () => {
    expect(isOlderVersion("3.1.2", "3.2.1")).toBe(true);
    expect(isOlderVersion(null, "3.2.1")).toBe(true);
    expect(isOlderVersion("3.2.1", "3.2.1")).toBe(false);
    expect(isOlderVersion("3.10.0", "3.2.1")).toBe(false);
    expect(isOlderVersion("4.0.0", "3.2.1")).toBe(false);
  });
});
