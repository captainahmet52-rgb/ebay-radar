// Reklam videosu senaryosu — Haiku ürün görselini GÖRÜR, 4 sahnelik hareket
// talimatı (image-to-video) + ~20 sn İngilizce seslendirme metni yazar.
// Sahnelerin hepsi ürün fotoğrafından başlar (ürün görünümü bozulmasın diye);
// fark kamera hareketi ve sahne bağlamıdır.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { RISKY_CLAIMS, cleanSupplierTitle, extractJson } from "@/lib/shopify/product-copy";

const MODEL = "claude-haiku-4-5";

export const AD_SCENE_ROLES = ["hook", "product", "use", "cta"] as const;
export type AdSceneRole = (typeof AD_SCENE_ROLES)[number];

export const AD_SCENE_SECONDS = 5;
export const AD_VIDEO_SECONDS = AD_SCENE_ROLES.length * AD_SCENE_SECONDS;

// ~2.3 kelime/sn; seslendirme videodan uzun olmasın (kesilmesin)
const VOICE_MIN_WORDS = 25;
const VOICE_MAX_WORDS = 46;

export interface AdStoryboard {
  gender: "male" | "female";
  voiceover: string;
  scenes: { role: AdSceneRole; prompt: string }[];
}

const RawSchema = z.object({
  gender: z.string().optional(),
  voiceover: z.string(),
  scenes: z.array(z.object({ role: z.string().optional(), prompt: z.string() })),
});

// Video modelleri yazıyı bozar; sahnede yazı/logo istemeyelim
const NO_TEXT = "no text, no captions, no logos, no watermark";

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

/** Seslendirmeyi kelime sınırına keser (cümle sonunda bitirmeye çalışır). */
export function clampVoiceover(text: string, maxWords = VOICE_MAX_WORDS): string {
  const clean = text.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  const words = clean.split(" ");
  if (words.length <= maxWords) return clean;
  const cut = words.slice(0, maxWords).join(" ");
  const lastStop = Math.max(cut.lastIndexOf("."), cut.lastIndexOf("!"), cut.lastIndexOf("?"));
  return lastStop > cut.length * 0.5 ? cut.slice(0, lastStop + 1) : `${cut}.`;
}

/** AI olmadan / AI çıktısı riskliyse kullanılan güvenli senaryo. */
export function fallbackStoryboard(productTitle: string): AdStoryboard {
  const name = cleanSupplierTitle(productTitle).split(" ").slice(0, 5).join(" ");
  return {
    gender: "female",
    voiceover:
      `Okay, you need to see this. The ${name}. ` +
      "Look at the details up close. It just makes everyday life a little easier. " +
      "Honestly, I did not expect to love it this much. Tap the link and grab yours today.",
    scenes: [
      { role: "hook", prompt: `Fast dramatic camera push-in on the product, energetic reveal, studio lighting, ${NO_TEXT}` },
      { role: "product", prompt: `Slow smooth 360 orbit around the product, close-up details, soft light, ${NO_TEXT}` },
      { role: "use", prompt: `A person's hands picking up and using the product naturally in a cozy home, ${NO_TEXT}` },
      { role: "cta", prompt: `Product centered, gentle camera pull-back, clean bright background, ${NO_TEXT}` },
    ],
  };
}

/**
 * Model çıktısını doğrular ve sınırlara çeker (saf). Sahne sayısı tutmazsa,
 * seslendirme çok kısaysa ya da riskli vaat varsa hata (çağıran şablona düşer).
 */
export function parseStoryboard(text: string): AdStoryboard {
  const raw = RawSchema.parse(JSON.parse(extractJson(text)));
  if (raw.scenes.length < AD_SCENE_ROLES.length) throw new Error("Sahne sayısı eksik");

  const voiceover = clampVoiceover(raw.voiceover);
  if (wordCount(voiceover) < VOICE_MIN_WORDS) throw new Error("Seslendirme çok kısa");
  const risky = voiceover.match(RISKY_CLAIMS);
  if (risky) throw new Error(`Riskli vaat: "${risky[0]}"`);

  const scenes = AD_SCENE_ROLES.map((role, i) => {
    const prompt = raw.scenes[i].prompt.replace(/\s+/g, " ").trim().slice(0, 400);
    if (prompt.length < 10) throw new Error("Sahne talimatı boş");
    return { role, prompt: `${prompt}, ${NO_TEXT}` };
  });

  return { gender: raw.gender?.toLowerCase() === "male" ? "male" : "female", voiceover, scenes };
}

const SUPPORTED_MIME = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
type ImageMime = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

async function imageToBase64(url: string): Promise<{ data: string; mime: ImageMime }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Ürün görseli indirilemedi (${res.status})`);
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  return {
    data: Buffer.from(await res.arrayBuffer()).toString("base64"),
    mime: (SUPPORTED_MIME.has(mime) ? mime : "image/jpeg") as ImageMime,
  };
}

function buildInstruction(productTitle: string): string {
  return `The image is a PRODUCT photo. Product: ${productTitle}

Write a ${AD_VIDEO_SECONDS}-second vertical social media AD (Meta/TikTok, US audience) made of
4 clips of ${AD_SCENE_SECONDS} seconds. Every clip is generated FROM THIS PHOTO by an
image-to-video model, so each prompt describes camera motion and what happens around
the product. Never change the product's look, color or shape.

Clip order:
1. hook — scroll-stopping first second (fast push-in, dramatic reveal, motion)
2. product — close-up details, slow orbit, satisfying texture/light
3. use — the product in real use (hands using it, lifestyle setting fitting the product)
4. cta — product hero shot, calm camera, clean background

VOICEOVER: natural spoken US English, ${VOICE_MIN_WORDS}-${VOICE_MAX_WORDS} words total, friendly, not salesy.
Open with curiosity, mention one concrete benefit you can SEE in the photo, end with
"tap the link" style call to action. FORBIDDEN: health/medical claims, guarantees,
shipping promises, prices, discounts, "amazing", "game-changer", "life-changing".

Return ONLY JSON:
{"gender":"female|male","voiceover":"...","scenes":[{"role":"hook","prompt":"..."},{"role":"product","prompt":"..."},{"role":"use","prompt":"..."},{"role":"cta","prompt":"..."}]}
Prompts in English, max 40 words each.`;
}

/** Senaryoyu AI ile yazar; AI yoksa/başarısızsa güvenli şablon (video yine çıkar). */
export async function writeAdStoryboard(
  productImageUrl: string,
  productTitle: string,
  log: (msg: string) => void = () => {}
): Promise<AdStoryboard> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fallbackStoryboard(productTitle);
  try {
    const image = await imageToBase64(productImageUrl);
    // Tek deneme: FAZ 1 istek süresine (maxDuration) sığmalı
    const client = new Anthropic({ apiKey, timeout: 40_000, maxRetries: 0 });
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: image.mime, data: image.data } },
            { type: "text", text: buildInstruction(productTitle) },
          ],
        },
      ],
    });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return parseStoryboard(text);
  } catch (err) {
    log(`Senaryo AI ile yazılamadı, şablon kullanılıyor: ${err instanceof Error ? err.message : String(err)}`);
    return fallbackStoryboard(productTitle);
  }
}
