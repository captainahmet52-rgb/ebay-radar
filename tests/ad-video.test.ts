import { describe, it, expect, vi } from "vitest";

// Saf fonksiyonlar test ediliyor — dış servisler yüklenmesin
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@fal-ai/client", () => ({ fal: {}, ApiError: class extends Error {} }));

import { clampVoiceover, fallbackStoryboard, parseStoryboard, AD_SCENE_ROLES } from "@/lib/ad-video/storyboard";
import { buildComposeTracks } from "@/lib/ad-video/fal-scenes";
import { sceneProgress, parseScenes, type AdScene } from "@/lib/ad-video/pipeline";

const VOICE =
  "Okay, you need to see this little organizer. Everything finally has a place on my desk. " +
  "The compartments are deep enough for chargers and pens. It honestly made my mornings calmer. " +
  "Tap the link and grab yours.";

function boardJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    gender: "male",
    voiceover: VOICE,
    scenes: AD_SCENE_ROLES.map((r) => ({ role: r, prompt: `Camera ${r} motion around the product, soft light` })),
    ...overrides,
  });
}

describe("clampVoiceover", () => {
  it("kısa metni olduğu gibi bırakır, [etiket]leri temizler", () => {
    expect(clampVoiceover("[excited] Hello   there.")).toBe("Hello there.");
  });

  it("uzun metni kelime sınırında cümle sonuna keser", () => {
    const long = Array.from({ length: 20 }, (_, i) => `Sentence number ${i} here.`).join(" ");
    const out = clampVoiceover(long, 10);
    expect(out.split(" ").length).toBeLessThanOrEqual(10);
    expect(out.endsWith(".")).toBe(true);
  });
});

describe("parseStoryboard", () => {
  it("geçerli çıktıyı 4 sahneye çevirir ve yazı yasağı ekler", () => {
    const b = parseStoryboard("```json\n" + boardJson() + "\n```");
    expect(b.gender).toBe("male");
    expect(b.scenes.map((s) => s.role)).toEqual([...AD_SCENE_ROLES]);
    expect(b.scenes.every((s) => s.prompt.includes("no text"))).toBe(true);
  });

  it("eksik sahnede hata verir", () => {
    expect(() => parseStoryboard(boardJson({ scenes: [{ prompt: "only one scene here" }] }))).toThrow();
  });

  it("çok kısa seslendirmede hata verir", () => {
    expect(() => parseStoryboard(boardJson({ voiceover: "Buy it now." }))).toThrow();
  });

  it("bilinmeyen cinsiyet kadına düşer", () => {
    expect(parseStoryboard(boardJson({ gender: "robot" })).gender).toBe("female");
  });
});

describe("fallbackStoryboard", () => {
  it("4 sahne ve yeterli uzunlukta seslendirme üretir", () => {
    const b = fallbackStoryboard("2024 NEW Hot Sale Desk Organizer Free Shipping");
    expect(b.scenes).toHaveLength(4);
    expect(b.voiceover.split(" ").length).toBeGreaterThanOrEqual(25);
  });
});

describe("buildComposeTracks", () => {
  it("sahneleri 5 sn arayla dizer, sesi tüm süreye yayar", () => {
    const tracks = buildComposeTracks(["a", "b", "c", "d"], "voice.mp3");
    expect(tracks[0].keyframes.map((k) => k.timestamp)).toEqual([0, 5000, 10000, 15000]);
    expect(tracks[1]).toMatchObject({ type: "audio", keyframes: [{ url: "voice.mp3", timestamp: 0, duration: 20000 }] });
  });

  it("ses yoksa yalnız video izi", () => {
    expect(buildComposeTracks(["a"], null)).toHaveLength(1);
  });
});

describe("sceneProgress", () => {
  const scenes: AdScene[] = [
    { role: "hook", prompt: "p", requestId: "r1" },
    { role: "product", prompt: "p", requestId: "r2", videoUrl: "saved.mp4" },
  ];

  it("biri bekliyorsa pending", () => {
    expect(sceneProgress(scenes, [{ status: "pending" }, null]).kind).toBe("pending");
  });

  it("biri patladıysa failed", () => {
    expect(sceneProgress(scenes, [{ status: "failed" }, null]).kind).toBe("failed");
  });

  it("hepsi bittiyse sıralı URL'lerle ready (kayıtlı URL korunur)", () => {
    expect(sceneProgress(scenes, [{ status: "done", url: "new.mp4" }, null])).toEqual({
      kind: "ready",
      urls: ["new.mp4", "saved.mp4"],
    });
  });

  it("sahne yoksa failed", () => {
    expect(sceneProgress([], []).kind).toBe("failed");
  });
});

describe("parseScenes", () => {
  it("bozuk JSON'da boş dizi döner", () => {
    expect(parseScenes("x")).toEqual([]);
    expect(parseScenes([{ role: "hook", prompt: "p" }])).toHaveLength(1);
  });
});
