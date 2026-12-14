// Metin üretimi için ortak LLM katmanı (eBay ilan metni + varyasyon çıkarımı).
// Sıra: önce kendi sunucumuzdaki OmniRoute ağ geçidi (OpenAI uyumlu, ücretsiz modeller),
// o hata verirse ve ANTHROPIC_API_KEY varsa Anthropic yedeği. İkisi de yoksa hata.
//
// env (anahtar DEĞERLERİ asla koda yazılmaz / hata mesajına sızmaz):
//   OMNIROUTE_BASE_URL  ağ geçidi adresi (sondaki "/" ve "/v1" atılır)
//   OMNIROUTE_API_KEY   opsiyonel — yalnız doluysa Bearer başlığı gider
//   OMNIROUTE_MODEL     varsayılan "kombo1"
//   ANTHROPIC_API_KEY   yedek sağlayıcı

import Anthropic from "@anthropic-ai/sdk";

const DEFAULT_OMNIROUTE_MODEL = "kombo1";
const OMNIROUTE_TIMEOUT_MS = 90_000;
const ANTHROPIC_TIMEOUT_MS = 60_000;
const ERROR_BODY_MAX = 200;

export type TextAiProvider = "omniroute" | "anthropic";

export interface GenerateTextOptions {
  prompt: string;
  maxTokens: number;
  /** Anthropic yedeğinde kullanılacak model (OmniRoute modeli OMNIROUTE_MODEL'den gelir). */
  anthropicModel: string;
  /** Test için enjekte edilebilir; varsayılan global fetch. */
  fetchImpl?: typeof fetch;
}

/** OMNIROUTE_BASE_URL: boşluk, sondaki "/" ve "/v1" atılır (Radar ile aynı normalizasyon). */
function omnirouteBaseUrl(): string {
  return process.env.OMNIROUTE_BASE_URL?.trim().replace(/\/+$/, "").replace(/\/v1$/, "") || "";
}

function anthropicKey(): string {
  return process.env.ANTHROPIC_API_KEY?.trim() ?? "";
}

export function isTextAiConfigured(): boolean {
  return Boolean(omnirouteBaseUrl() || anthropicKey());
}

export function textAiProviderName(): TextAiProvider | null {
  if (omnirouteBaseUrl()) return "omniroute";
  if (anthropicKey()) return "anthropic";
  return null;
}

/** OpenAI içeriği: düz metin ya da {type:"text",text} parça dizisi → tek metin (saf). */
function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((p) => {
      const part = p as { type?: unknown; text?: unknown };
      return typeof part?.text === "string" && (part.type === undefined || part.type === "text") ? part.text : "";
    })
    .join("");
}

async function generateViaOmniroute(opts: GenerateTextOptions, baseUrl: string): Promise<string> {
  const apiKey = process.env.OMNIROUTE_API_KEY?.trim();
  const model = process.env.OMNIROUTE_MODEL?.trim() || DEFAULT_OMNIROUTE_MODEL;
  const doFetch = opts.fetchImpl ?? fetch;
  const res = await doFetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      max_tokens: opts.maxTokens,
      stream: false,
      messages: [{ role: "user", content: opts.prompt }],
    }),
    signal: AbortSignal.timeout(OMNIROUTE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`OmniRoute hatası ${res.status}: ${body.slice(0, ERROR_BODY_MAX)}`);
  }
  const json = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  const text = contentToText(json.choices?.[0]?.message?.content).trim();
  if (!text) throw new Error("OmniRoute boş yanıt döndü");
  return text;
}

async function generateViaAnthropic(opts: GenerateTextOptions, apiKey: string): Promise<string> {
  const client = new Anthropic({ apiKey, timeout: ANTHROPIC_TIMEOUT_MS, maxRetries: 1 });
  const res = await client.messages.create({
    model: opts.anthropicModel,
    max_tokens: opts.maxTokens,
    messages: [{ role: "user", content: opts.prompt }],
  });
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

export async function generateText(opts: GenerateTextOptions): Promise<string> {
  const baseUrl = omnirouteBaseUrl();
  const claudeKey = anthropicKey();
  if (!baseUrl && !claudeKey) {
    throw new Error("Metin yapay zekası tanımlı değil (OMNIROUTE_BASE_URL veya ANTHROPIC_API_KEY)");
  }
  if (!baseUrl) return generateViaAnthropic(opts, claudeKey);
  try {
    return await generateViaOmniroute(opts, baseUrl);
  } catch (err) {
    if (!claudeKey) throw err;
    console.warn(
      "[text-llm] OmniRoute başarısız, Anthropic yedeğine geçiliyor:",
      err instanceof Error ? err.message : String(err)
    );
    return generateViaAnthropic(opts, claudeKey);
  }
}
