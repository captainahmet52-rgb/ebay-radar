import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ generateText: vi.fn() }));

vi.mock("@/lib/ai/text-llm", () => ({
  generateText: mocks.generateText,
  isTextAiConfigured: () => true,
}));

import { generateEbayCopy, type EbayCopyInput } from "@/lib/ebay/listing-copy";

const input: EbayCopyInput = {
  amazonTitle: "Desk Fan",
  details: null,
  aspects: [],
  language: "en",
  competitor: null,
};

beforeEach(() => {
  mocks.generateText.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {}).mockClear();
});

describe("generateEbayCopy: ayrıştırma teşhisi", () => {
  it("ayrıştırma hatasında her denemede tek uyarı yazar (deneme no + ilk 200 karakter); fırlatılan hataya yanıt girmez", async () => {
    const secretish = "NOT-JSON " + "x".repeat(400);
    mocks.generateText.mockResolvedValue(secretish);
    const err = await generateEbayCopy(input).catch((e: Error) => e);
    expect((err as Error).message).not.toContain("NOT-JSON");
    const warn = vi.mocked(console.warn);
    expect(warn).toHaveBeenCalledTimes(2);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("deneme 1");
    expect(String(warn.mock.calls[1][0])).toContain("deneme 2");
    expect(line).toContain(JSON.stringify(secretish.slice(0, 200)));
    expect(line).not.toContain(secretish.slice(0, 201));
  });

  it("sağlayıcı hatasında (yanıt yok) uyarı yazılmaz", async () => {
    mocks.generateText.mockRejectedValue(new Error("API 500"));
    await expect(generateEbayCopy(input)).rejects.toThrow("API 500");
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("düşünme token'ları da sayıldığı için en az 8000 max_tokens ister", async () => {
    mocks.generateText.mockRejectedValue(new Error("API 500"));
    await generateEbayCopy(input).catch(() => undefined);
    expect(mocks.generateText.mock.calls[0][0].maxTokens).toBeGreaterThanOrEqual(8000);
  });
});
