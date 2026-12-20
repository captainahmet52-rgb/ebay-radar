import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchRadarConcept, isRadarConceptConfigured } from "@/lib/etsy/radar-concept";

const copy = {
  title: "Sleepy Fox Crochet Keychain Cute Animal Bag Charm",
  description: "A cozy crocheted fox keychain with a rounded, sturdy shape. A sweet gift for animal lovers and collectors.",
  tags: Array.from({ length: 13 }, (_, i) => `fox gift ${i}`),
};
const okBody = { success: true, data: { subject: "Sleepy Fox", details: "A curled-up fox with a round tail.", ...copy }, error: null };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const input = { category: "Crochet", product: "small crochet keychain", productDetail: "detail", avoid: ["a", "b"] };

beforeEach(() => {
  vi.stubEnv("RADAR_API_URL", "https://radar.example/");
  vi.stubEnv("RADAR_APP_PASSWORD", "s3cret-pass");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Radar konsept istemcisi", () => {
  it("adres veya parola boşsa yapılandırılmış sayılmaz", () => {
    expect(isRadarConceptConfigured()).toBe(true);
    vi.stubEnv("RADAR_APP_PASSWORD", "  ");
    expect(isRadarConceptConfigured()).toBe(false);
    vi.stubEnv("RADAR_APP_PASSWORD", "x");
    vi.stubEnv("RADAR_API_URL", "");
    expect(isRadarConceptConfigured()).toBe(false);
  });

  it("doğru adres, Basic auth ve kategori eşlemesiyle istek atar", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(okBody));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchRadarConcept(input);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://radar.example/api/etsy/concept");
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from(":s3cret-pass").toString("base64")}`);
    expect(JSON.parse(init.body)).toEqual({ category: "tığ işi", product: input.product, productDetail: "detail", avoid: ["a", "b"] });
    expect(result.idea).toEqual({ subject: "Sleepy Fox", details: "A curled-up fox with a round tail." });
    expect(result.copy.tags).toHaveLength(13);
  });

  it("eşlenmeyen kategoriyi null, avoid listesini 250 x 300 ile sınırlar", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(okBody));
    vi.stubGlobal("fetch", fetchMock);
    await fetchRadarConcept({ ...input, category: "Tshirt", avoid: Array.from({ length: 300 }, () => "x".repeat(400)) });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.category).toBeNull();
    expect(body.avoid).toHaveLength(250);
    expect(body.avoid[0]).toHaveLength(300);
  });

  it("HTTP hata mesajı parola veya adres sızdırmaz", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ error: "x" }, 429)));
    const error = await fetchRadarConcept(input).catch((e: Error) => e);
    expect((error as Error).message).toBe("Radar HTTP 429");
    expect((error as Error).message).not.toMatch(/s3cret|radar\.example/);
  });

  it("success:false ve eksik alanı reddeder", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ success: false, data: null, error: "e" })));
    await expect(fetchRadarConcept(input)).rejects.toThrow("Radar HTTP 200");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ success: true, data: { ...okBody.data, details: undefined } })));
    await expect(fetchRadarConcept(input)).rejects.toThrow("Radar HTTP 200");
  });

  it("kurala uymayan ilan metnini reddeder", async () => {
    const bad = { ...okBody, data: { ...okBody.data, tags: ["only one"] } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(bad)));
    await expect(fetchRadarConcept(input)).rejects.toThrow(/Etiket sayısı/);
  });
});
