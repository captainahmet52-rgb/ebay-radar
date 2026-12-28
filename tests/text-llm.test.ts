import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const anthropicCreate = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: anthropicCreate };
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { generateText, isTextAiConfigured, textAiProviderName } from "@/lib/ai/text-llm";
import { parseEbayCopy, type EbayCopyInput } from "@/lib/ebay/listing-copy";

const BASE = { prompt: "merhaba", maxTokens: 123, anthropicModel: "claude-test" };

function okResponse(content: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

function fetchReturning(res: Response) {
  return vi.fn(async () => res) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

function callOf(f: ReturnType<typeof vi.fn>) {
  const [url, init] = f.mock.calls[0] as [string, RequestInit];
  return { url, init, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
}

function clearEnv() {
  vi.stubEnv("CODEX_BASE_URL", "");
  vi.stubEnv("OMNIROUTE_BASE_URL", "");
  vi.stubEnv("OMNIROUTE_API_KEY", "");
  vi.stubEnv("OMNIROUTE_MODEL", "");
  vi.stubEnv("ANTHROPIC_API_KEY", "");
}

beforeEach(() => {
  anthropicCreate.mockReset();
  clearEnv();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("isTextAiConfigured / textAiProviderName", () => {
  it("hiçbiri yoksa false / null", () => {
    expect(isTextAiConfigured()).toBe(false);
    expect(textAiProviderName()).toBeNull();
  });
  it("yalnız OmniRoute → omniroute", () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    expect(isTextAiConfigured()).toBe(true);
    expect(textAiProviderName()).toBe("omniroute");
  });
  it("yalnız Anthropic → anthropic", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    expect(isTextAiConfigured()).toBe(true);
    expect(textAiProviderName()).toBe("anthropic");
  });
  it("ikisi de varsa omniroute önce gelir", () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    expect(textAiProviderName()).toBe("omniroute");
  });
  it("yalnız Codex köprüsü → codex", () => {
    vi.stubEnv("CODEX_BASE_URL", "http://radar-codex:8787");
    expect(isTextAiConfigured()).toBe(true);
    expect(textAiProviderName()).toBe("codex");
  });
  it("hepsi varsa omniroute önce gelir, codex yedek", () => {
    vi.stubEnv("CODEX_BASE_URL", "http://radar-codex:8787");
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    expect(textAiProviderName()).toBe("omniroute");
  });
});

describe("generateText — OmniRoute", () => {
  beforeEach(() => vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128/"));

  it.each(["http://x:20128/", "http://x:20128/v1", "http://x:20128/v1/", "  http://x:20128  "])(
    "adres %s → /v1/chat/completions",
    async (base) => {
      vi.stubEnv("OMNIROUTE_BASE_URL", base);
      const f = fetchReturning(okResponse("selam"));
      await generateText({ ...BASE, fetchImpl: f });
      expect(callOf(f).url).toBe("http://x:20128/v1/chat/completions");
    }
  );

  it("varsayılan model kombo1, tek user mesajı, stream:false, max_tokens, temperature yok", async () => {
    const f = fetchReturning(okResponse("selam"));
    const out = await generateText({ ...BASE, fetchImpl: f });
    const { body, init } = callOf(f);
    expect(out).toBe("selam");
    expect(init.method).toBe("POST");
    expect(body.model).toBe("kombo1");
    expect(body.stream).toBe(false);
    expect(body.max_tokens).toBe(123);
    expect(body.messages).toEqual([{ role: "user", content: "merhaba" }]);
    expect("temperature" in body).toBe(false);
  });

  it("OMNIROUTE_MODEL verilirse onu kullanır", async () => {
    vi.stubEnv("OMNIROUTE_MODEL", "baska");
    const f = fetchReturning(okResponse("x"));
    await generateText({ ...BASE, fetchImpl: f });
    expect(callOf(f).body.model).toBe("baska");
  });

  it("anahtar yoksa Authorization başlığı gitmez", async () => {
    const f = fetchReturning(okResponse("x"));
    await generateText({ ...BASE, fetchImpl: f });
    expect(callOf(f).headers.Authorization).toBeUndefined();
  });

  it("anahtar varsa Bearer gider", async () => {
    vi.stubEnv("OMNIROUTE_API_KEY", "gizli-anahtar");
    const f = fetchReturning(okResponse("x"));
    await generateText({ ...BASE, fetchImpl: f });
    expect(callOf(f).headers.Authorization).toBe("Bearer gizli-anahtar");
  });

  it("dizi içerik (text parçaları) birleştirilir", async () => {
    const f = fetchReturning(
      okResponse([
        { type: "text", text: "bir " },
        { type: "image", text: "yok sayılır" },
        { type: "text", text: "iki" },
      ])
    );
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("bir iki");
  });

  it("boş yanıt hata verir", async () => {
    const f = fetchReturning(okResponse("   "));
    await expect(generateText({ ...BASE, fetchImpl: f })).rejects.toThrow(/boş yanıt/);
  });

  it("ok olmayan durum hata verir; gövde 200 karaktere kesilir", async () => {
    const f = fetchReturning(new Response("A".repeat(500) + "SIZMAMALI", { status: 502 }));
    const err = await generateText({ ...BASE, fetchImpl: f }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const msg = (err as Error).message;
    expect(msg).toContain("502");
    expect(msg).not.toContain("SIZMAMALI");
    expect(msg.length).toBeLessThan(300);
  });

  it("hata mesajı anahtar değerini içermez", async () => {
    vi.stubEnv("OMNIROUTE_API_KEY", "gizli-anahtar");
    const f = fetchReturning(new Response("kötü istek", { status: 400 }));
    const err = (await generateText({ ...BASE, fetchImpl: f }).catch((e: Error) => e)) as Error;
    expect(err.message).not.toContain("gizli-anahtar");
  });

  it("OmniRoute başarısız + Anthropic anahtarı yok → hata fırlatır, Anthropic çağrılmaz", async () => {
    const f = fetchReturning(new Response("x", { status: 500 }));
    await expect(generateText({ ...BASE, fetchImpl: f })).rejects.toThrow(/OmniRoute/);
    expect(anthropicCreate).not.toHaveBeenCalled();
  });
});

describe("generateText — Codex köprüsü (OmniRoute'tan sonra yedek)", () => {
  beforeEach(() => {
    vi.stubEnv("CODEX_BASE_URL", " http://radar-codex:8787/v1/ ");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("hepsi tanımlıyken önce OmniRoute çağrılır, Codex çağrılmaz", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    const f = fetchReturning(okResponse("omni"));
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("omni");
    expect(f).toHaveBeenCalledTimes(1);
    expect(callOf(f).url).toBe("http://x:20128/v1/chat/completions");
    expect(anthropicCreate).not.toHaveBeenCalled();
  });

  it("OmniRoute 503 verirse Codex'e düşer; adres normalleşir, model codex, Authorization yok, OMNIROUTE_API_KEY gitmez", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("OMNIROUTE_API_KEY", "gizli-anahtar");
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response("kapalı", { status: 503 }))
      .mockResolvedValueOnce(okResponse("codex cevabı")) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("codex cevabı");
    const [url, init] = f.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("http://radar-codex:8787/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(String(init.body)).model).toBe("codex");
    expect(JSON.stringify(init)).not.toContain("gizli-anahtar");
  });

  it("OmniRoute ağ hatası (fetch reddi) da Codex'e düşürür", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    const f = vi
      .fn()
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(okResponse("codex")) as unknown as typeof fetch;
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("codex");
  });

  it("OmniRoute + Codex başarısız → Anthropic", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    anthropicCreate.mockResolvedValue({ content: [{ type: "text", text: "claude" }] });
    const f = vi.fn(async () => new Response("x", { status: 429 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("claude");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("yalnız Codex tanımlı ve hata verirse onun hatası fırlar", async () => {
    const f = fetchReturning(new Response("kapalı", { status: 503 }));
    await expect(generateText({ ...BASE, fetchImpl: f })).rejects.toThrow(/Codex hatası 503: kapalı/);
  });

  it("Codex boş yanıt → 'Codex boş yanıt döndü'", async () => {
    const f = fetchReturning(okResponse("  "));
    await expect(generateText({ ...BASE, fetchImpl: f })).rejects.toThrow("Codex boş yanıt döndü");
  });
});

describe("generateText — finish_reason length (yarıda kesilen yanıt)", () => {
  const cut = () =>
    new Response(JSON.stringify({ choices: [{ message: { content: '{"title":"yarım' }, finish_reason: "length" }] }), { status: 200 });

  beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => undefined));

  it("OmniRoute kesilirse sıradaki sağlayıcıya (Codex) geçilir", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("CODEX_BASE_URL", "http://radar-codex:8787");
    const f = vi.fn().mockResolvedValueOnce(cut()).mockResolvedValueOnce(okResponse("tam")) as unknown as typeof fetch;
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("tam");
  });

  it("tek sağlayıcıysa 'yarıda kesildi' hatası fırlar", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    await expect(generateText({ ...BASE, fetchImpl: fetchReturning(cut()) })).rejects.toThrow(
      "OmniRoute yanıtı yarıda kesildi (token sınırı)"
    );
  });

  it("finish_reason stop ise normal döner", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    const ok = new Response(JSON.stringify({ choices: [{ message: { content: "tam" }, finish_reason: "stop" }] }), { status: 200 });
    expect(await generateText({ ...BASE, fetchImpl: fetchReturning(ok) })).toBe("tam");
  });
});

describe("generateText — Anthropic yedeği", () => {
  it("OmniRoute başarısız + anahtar var → Anthropic'e düşer", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    anthropicCreate.mockResolvedValue({ content: [{ type: "text", text: "claude " }, { type: "text", text: "cevabı" }] });
    const f = fetchReturning(new Response("kapalı", { status: 503 }));
    const out = await generateText({ ...BASE, fetchImpl: f });
    expect(out).toBe("claude cevabı");
    expect(anthropicCreate).toHaveBeenCalledWith({
      model: "claude-test",
      max_tokens: 123,
      messages: [{ role: "user", content: "merhaba" }],
    });
  });

  it("ağ hatası (fetch reddi) da yedeğe düşürür", async () => {
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    anthropicCreate.mockResolvedValue({ content: [{ type: "text", text: "yedek" }] });
    const f = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("yedek");
  });

  it("OmniRoute yoksa doğrudan Anthropic kullanılır", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    anthropicCreate.mockResolvedValue({ content: [{ type: "text", text: "tek" }] });
    const f = vi.fn() as unknown as typeof fetch;
    expect(await generateText({ ...BASE, fetchImpl: f })).toBe("tek");
    expect(f).not.toHaveBeenCalled();
  });

  it("hiçbiri tanımlı değilse hata fırlatır", async () => {
    await expect(generateText(BASE)).rejects.toThrow(/OMNIROUTE_BASE_URL veya ANTHROPIC_API_KEY/);
  });
});

describe("parseEbayCopy — Gemini tarzı ```json çitli yanıt", () => {
  const input: EbayCopyInput = {
    amazonTitle: "Acme Portable Neck Fan 4000mAh",
    details: { brand: "Acme", bullets: ["Quiet design"], specs: {}, images: [] },
    aspects: [],
    language: "en",
  };
  const json = JSON.stringify({
    title: "Acme Portable Neck Fan Bladeless Rechargeable USB Hands Free Cooling 4000mAh",
    intro: "A hands-free bladeless neck fan that keeps you cool anywhere you go.",
    bullets: ["Quiet motor for everyday use", "Rechargeable 4000mAh battery"],
    details: "",
    aspects: {},
  });

  it("```json çiti ve önsöz/sonsöz ile parse olur", () => {
    const text = `Tabii, işte ilan metni:\n\`\`\`json\n${json}\n\`\`\`\nUmarım yardımcı olur.`;
    const copy = parseEbayCopy(text, input);
    expect(copy.title).toContain("Acme Portable Neck Fan");
    expect(copy.description).toContain("<ul>");
  });
});

describe("generateText — görselli istek", () => {
  const images = ["data:image/jpeg;base64,QUJD"];

  it("önce Codex'e gider, görsel içerik parçası olarak eklenir", async () => {
    vi.stubEnv("CODEX_BASE_URL", "http://radar-codex:8787");
    vi.stubEnv("OMNIROUTE_BASE_URL", "http://x:20128");
    const f = fetchReturning(okResponse("tamam"));
    await generateText({ ...BASE, images, fetchImpl: f });
    const { url, body } = callOf(f);
    expect(url).toContain("radar-codex");
    expect(body.messages[0].content).toEqual([
      { type: "text", text: "merhaba" },
      { type: "image_url", image_url: { url: images[0] } },
    ]);
  });

  it("Anthropic'e base64 blok olarak gider", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    anthropicCreate.mockResolvedValue({ content: [{ type: "text", text: "ok" }] });
    await generateText({ ...BASE, images });
    expect(anthropicCreate.mock.calls[0][0].messages[0].content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "QUJD" },
    });
  });
});
