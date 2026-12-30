import { beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  prisma: {
    etsyStore: { findUnique: vi.fn() },
    etsyCatalogPrice: { findUnique: vi.fn(), findMany: vi.fn() },
    etsyProduct: { findMany: vi.fn(), create: vi.fn() },
    etsyIdea: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  } as any,
  radarConfigured: vi.fn(),
  fetchRadar: vi.fn(),
  createJob: vi.fn(),
  titles: vi.fn(),
  weights: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/etsy/radar-concept", () => ({ isRadarConceptConfigured: m.radarConfigured, fetchRadarConcept: m.fetchRadar }));
vi.mock("@/lib/etsy/radar-trends", async (original) => ({
  ...(await original<typeof import("@/lib/etsy/radar-trends")>()), topSellerTitles: m.titles, productTypeWeights: m.weights,
}));
vi.mock("@/lib/etsy/quota", () => ({ etsyQuota: vi.fn().mockResolvedValue({ remaining: 5 }) }));
vi.mock("@/lib/etsy/media", () => ({ saveEtsyImage: vi.fn().mockResolvedValue("/media/x.png") }));
vi.mock("@/lib/sharkapi", () => ({
  PROMPT_MAX: 4000,
  isSharkApiConfigured: () => true,
  findJobByClientRef: vi.fn().mockResolvedValue(null),
  createJob: m.createJob,
  getJob: vi.fn(),
}));

import { produceEtsyProduct } from "@/lib/etsy/produce-product";

const copy = {
  title: "Sleepy Fox Crochet Keychain Cute Animal Bag Charm",
  description: "A cozy crocheted fox keychain with a rounded, sturdy shape. A sweet gift for animal lovers and collectors.",
  tags: Array.from({ length: 13 }, (_, i) => `fox gift ${i}`),
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.spyOn(console, "info").mockImplementation(() => {});
  m.titles.mockResolvedValue([]);
  m.weights.mockResolvedValue(new Map());
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.prisma.etsyStore.findUnique.mockResolvedValue({
    id: "s1", userId: "u1", status: "active", paymentStatus: "paid", planExpiresAt: null, category: "Crochet",
    subCategory: "Anahtarlık", currency: "USD", extraImages: false, imagePrompts: [], referenceImage: null, plan: "x", planPeriodStart: null,
  });
  m.prisma.etsyCatalogPrice.findUnique.mockResolvedValue({ active: true, priceUsd: 10, priceTry: 300, referenceImage: null });
  m.prisma.etsyProduct.findMany.mockResolvedValue([]);
  m.prisma.etsyIdea.findMany.mockResolvedValue([]);
  m.prisma.etsyIdea.create.mockResolvedValue({ id: "idea1" });
  m.prisma.etsyIdea.deleteMany.mockResolvedValue({ count: 1 });
  m.prisma.etsyProduct.create.mockResolvedValue({ id: "p1" });
  m.radarConfigured.mockReturnValue(true);
  m.fetchRadar.mockResolvedValue({ idea: { subject: "Sleepy Fox", details: "A curled-up fox with a round tail." }, copy });
  m.createJob.mockResolvedValue({ id: "j", status: "done", image_url: "https://img.example/a.png" });
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(PNG)));
});

describe("Etsy üretim akışı: Radar fikri", () => {
  it("Radar fikri kullanılır, OpenAI çağrılmaz; başarıda fikir serbest bırakılmaz", async () => {
    await expect(produceEtsyProduct("s1", "run1")).resolves.toBe("p1");
    expect(m.fetchRadar).toHaveBeenCalledTimes(1);
    expect((globalThis.fetch as any).mock.calls.some((c: any[]) => String(c[0]).includes("openai"))).toBe(false);
    expect(m.prisma.etsyIdea.create.mock.calls[0][0].data.subject).toBe("Sleepy Fox");
    expect(m.prisma.etsyIdea.deleteMany).not.toHaveBeenCalled();
  });

  it("Radar hatasında mevcut OpenAI yoluna düşer", async () => {
    vi.stubEnv("VITE_OPENAI_API_KEY", "test-key");
    const answers = [{ subject: "Round Owl", details: "A round owl with two big eyes." }, copy];
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) =>
      String(url).includes("openai")
        ? Response.json({ choices: [{ message: { content: JSON.stringify(answers.shift()) } }] })
        : new Response(PNG)));
    m.fetchRadar.mockRejectedValue(new Error("Radar HTTP 500"));
    await expect(produceEtsyProduct("s1", "run1")).resolves.toBe("p1");
    expect(m.prisma.etsyIdea.create.mock.calls[0][0].data.subject).toBe("Round Owl");
    expect(console.warn).toHaveBeenCalledWith("[etsy/produce] Radar fikri alınamadı, yedek yola geçildi:", "Radar HTTP 500");
    expect((globalThis.fetch as any).mock.calls.some((c: any[]) => String(c[0]).includes("openai"))).toBe(true);
    const openAiCall = (globalThis.fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes("openai"));
    const requestBody = JSON.parse(openAiCall[1].body);
    expect(requestBody).toMatchObject({ model: "gpt-6-luna", reasoning_effort: "none", response_format: { type: "json_object" } });
    expect(requestBody).not.toHaveProperty("max_tokens");
  });

  it("USD mağazada Radar ve OpenAI düşerse hazır liste kullanılmaz, fikir/görsel işi başlamaz", async () => {
    vi.stubEnv("VITE_OPENAI_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    m.fetchRadar.mockRejectedValue(new Error("Radar HTTP 500"));
    await expect(produceEtsyProduct("s1", "run1")).rejects.toThrow(/hazır liste bu mağazada kapalı: .*VITE_OPENAI_API_KEY eksik/);
    expect(m.prisma.etsyIdea.create).not.toHaveBeenCalled();
    expect(m.createJob).not.toHaveBeenCalled();
  });

  it("TRY mağazada ikisi de düşerse hazır liste kullanılır", async () => {
    vi.stubEnv("VITE_OPENAI_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    m.prisma.etsyStore.findUnique.mockResolvedValue({ ...(await m.prisma.etsyStore.findUnique()), currency: "TRY" });
    m.fetchRadar.mockRejectedValue(new Error("Radar HTTP 500"));
    await expect(produceEtsyProduct("s1", "run1")).resolves.toBe("p1");
    expect(m.prisma.etsyIdea.create).toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("katalog metni seçildi"), expect.any(String));
  });

  it("görsel hatasında fikir serbest bırakılır ve özgün hata fırlar", async () => {
    m.createJob.mockResolvedValue({ id: "j", status: "failed", error: "refused" });
    await expect(produceEtsyProduct("s1", "run1")).rejects.toThrow("SharkAPI görsel işi failed: refused");
    expect(m.prisma.etsyIdea.deleteMany).toHaveBeenCalledWith({ where: { id: "idea1", product: { is: null } } });
  });

  it("serbest bırakma da patlarsa özgün hata yine fırlar", async () => {
    m.createJob.mockResolvedValue({ id: "j", status: "failed", error: "refused" });
    m.prisma.etsyIdea.deleteMany.mockRejectedValue(new Error("db down"));
    await expect(produceEtsyProduct("s1", "run1")).rejects.toThrow("refused");
    expect(console.error).toHaveBeenCalled();
  });

  it("karışık mağazada yalnız seçilen ürünler üretilir, kayıtlı eski tarif kullanılmaz", async () => {
    m.prisma.etsyStore.findUnique.mockResolvedValue({
      ...(await m.prisma.etsyStore.findUnique()), subCategory: "__MIXED__", productTypes: ["Amigurumi", "Dönence"],
      imagePrompts: Array.from({ length: 5 }, (_, i) => `ESKI TARIF anahtarlık sahnesi ${i}`),
    });
    m.prisma.etsyCatalogPrice.findMany.mockResolvedValue([{ subCategory: "Dönence" }]);
    await expect(produceEtsyProduct("s1", "run1")).resolves.toBe("p1");
    expect(m.prisma.etsyCatalogPrice.findMany.mock.calls[0][0].where.subCategory.in.toSorted()).toEqual(["Amigurumi", "Dönence"]);
    expect(m.prisma.etsyProduct.create.mock.calls[0][0].data.subCategory).toBe("Dönence");
    expect(JSON.stringify(m.createJob.mock.calls)).not.toContain("ESKI TARIF");
  });

  it("çok satan başlıklar hem Radar isteğine hem yedek yapay zekâ istemine gider", async () => {
    vi.stubEnv("VITE_OPENAI_API_KEY", "test-key");
    m.titles.mockResolvedValue(["Frog Couple Keychain Set"]);
    const answers = [{ subject: "Round Owl", details: "A round owl with two big eyes." }, copy];
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) =>
      String(url).includes("openai")
        ? Response.json({ choices: [{ message: { content: JSON.stringify(answers.shift()) } }] })
        : new Response(PNG)));
    m.fetchRadar.mockRejectedValue(new Error("Radar HTTP 500"));
    await expect(produceEtsyProduct("s1", "run1")).resolves.toBe("p1");
    expect(m.titles).toHaveBeenCalledWith("Crochet", "Anahtarlık");
    expect(m.fetchRadar.mock.calls[0][0].trend).toContain("Frog Couple Keychain Set");
    const ideaCall = (globalThis.fetch as any).mock.calls.find((c: any[]) => String(c[0]).includes("openai"));
    expect(ideaCall[1].body).toContain("Frog Couple Keychain Set");
  });

  it("karışık mağazada çok satanı bol olan tür daha sık seçilir, diğerleri de sıra alır", async () => {
    m.prisma.etsyStore.findUnique.mockResolvedValue({ ...(await m.prisma.etsyStore.findUnique()), subCategory: "__MIXED__", productTypes: ["Amigurumi", "Dönence"] });
    m.prisma.etsyCatalogPrice.findMany.mockResolvedValue([{ subCategory: "Amigurumi" }, { subCategory: "Dönence" }]);
    m.weights.mockResolvedValue(new Map([["Dönence", 5]]));
    for (let i = 0; i < 60; i++) await produceEtsyProduct("s1", `run${i}`);
    const made = m.prisma.etsyProduct.create.mock.calls.map((c: any[]) => c[0].data.subCategory);
    const mobiles = made.filter((name: string) => name === "Dönence").length;
    expect(mobiles).toBeGreaterThan(40);
    expect(mobiles).toBeLessThan(60);
  });
});
