import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const mocks = vi.hoisted(() => ({ generateText: vi.fn() }));
vi.mock("@/lib/ai/text-llm", () => ({ generateText: mocks.generateText }));

import { buildCheckPrompt, buildSheet, checkImages, judgeTiles } from "@/lib/ebay/image-check";

const tile = (index: number, texts: string[], over = {}) => ({ index, texts, sameProduct: true, physical: true, problem: "", ...over });
const answer = (...tiles: object[]) => "```json\n" + JSON.stringify({ tiles }) + "\n```";

describe("görsel kontrolü", () => {
  beforeEach(() => {
    mocks.generateText.mockReset();
  });

  it("doğru yazı geçer; satır bölünmesi ve büyük harf fark etmez", () => {
    const [r] = judgeTiles(answer(tile(1, ["WARM AIR", "Shoe Dryer", "0-120 Min"])), [{ index: 1, texts: ["Warm Air Shoe Dryer", "0-120 Min"] }]);
    expect(r.ok).toBe(true);
  });

  it("harf hatası, fazla yazı, farklı ürün ve imkânsız sahne geçmez", () => {
    const item = [{ index: 1, texts: ["Quiet Fan"] }];
    expect(judgeTiles(answer(tile(1, ["Quite Fan"])), item)[0]).toMatchObject({ ok: false, reason: "yazı farklı: Quite Fan" });
    expect(judgeTiles(answer(tile(1, ["Quiet Fan", "Sale"])), item)[0].ok).toBe(false);
    expect(judgeTiles(answer(tile(1, ["Quiet Fan"], { sameProduct: false })), item)[0].ok).toBe(false);
    expect(judgeTiles(answer(tile(1, ["Quiet Fan"], { physical: false })), item)[0].ok).toBe(false);
  });

  it("yazısız görselde yazı çıkarsa geçmez", () => {
    expect(judgeTiles(answer(tile(1, ["New"])), [{ index: 1, texts: [] }])[0].ok).toBe(false);
  });

  it("eksik kare varsa yanıt kullanılmaz", () => {
    expect(() => judgeTiles(answer(tile(1, [])), [{ index: 1, texts: [] }, { index: 2, texts: [] }])).toThrow(/2\. görsel/);
  });

  it("gerçek tablo üretir ve beklenen yazıyı modele söylemez", async () => {
    const png = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#f00" } }).png().toBuffer();
    const fetchMock = vi.fn().mockImplementation(async () => new Response(new Uint8Array(png)));
    vi.stubGlobal("fetch", fetchMock);
    mocks.generateText.mockResolvedValue(answer(tile(1, ["Easy Grip"])));
    const r = await checkImages("https://a/ref.jpg", [{ url: "https://b/1.png", texts: ["Easy Grip"] }]);
    vi.unstubAllGlobals();
    expect(r).toEqual([{ ok: true, reason: "" }]);
    expect(fetchMock.mock.calls[0][0]).toBe("https://a/ref.jpg");
    const call = mocks.generateText.mock.calls[0][0];
    expect(call.prompt).toBe(buildCheckPrompt(1));
    expect(call.prompt).not.toContain("Easy Grip");
    expect(call.images[0]).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("8 kare iki sıraya dizilir", async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#0f0" } }).png().toBuffer();
    const sheet = await buildSheet(Array.from({ length: 8 }, () => png));
    const meta = await sharp(Buffer.from(sheet.split(",")[1], "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([2624, 1312]);
  });
});
