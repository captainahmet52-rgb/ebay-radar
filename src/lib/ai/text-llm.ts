// Metin üretimi için ortak LLM katmanı (eBay ilan metni + varyasyon çıkarımı).
// Sıra: önce OmniRoute ağ geçidi (OpenAI uyumlu, ücretsiz modeller), o hata verirse aynı sunucudaki
// Codex köprüsü (Radar'ın sınırlı aboneliğini paylaşır → yalnız yedek), o da olmazsa Anthropic.
// Yalnız tanımlı olanlar denenir; sonuncusu da patlarsa onun hatası fırlar. Hiçbiri yoksa hata.
// Yanıt token sınırında kesilirse (finish_reason "length") hata sayılır, sıradakine geçilir.
//
// env (anahtar DEĞERLERİ asla koda yazılmaz / hata mesajına sızmaz):
//   CODEX_BASE_URL      opsiyonel — Codex köprüsü adresi (sondaki "/" ve "/v1" atılır); model/anahtar yok
//   OMNIROUTE_BASE_URL  ağ geçidi adresi (sondaki "/" ve "/v1" atılır)
//   OMNIROUTE_API_KEY   opsiyonel — yalnız doluysa OmniRoute'a Bearer başlığı gider (köprüye ASLA gitmez)
//   OMNIROUTE_MODEL     varsayılan "kombo1"
//   ANTHROPIC_API_KEY   yedek sağlayıcı

import Anthropic from "@anthropic-ai/sdk";

const DEFAULT_OMNIROUTE_MODEL = "kombo1";
const CODEX_MODEL = "codex"; // köprü modeli yok sayar; yalnız istek gövdesi dolu olsun diye
const OPENAI_COMPAT_TIMEOUT_MS = 90_000;
const ANTHROPIC_TIMEOUT_MS = 60_000;
const ERROR_BODY_MAX = 200;

export type TextAiProvider = "codex" | "omniroute" | "anthropic";

export interface GenerateTextOptions {
  prompt: string;
  maxTokens: number;
  /** Anthropic yedeğinde kullanılacak model (OmniRoute modeli OMNIROUTE_MODEL'den gelir). */
  anthropicModel: string;
  /** Modele gösterilecek görseller (base64 data: URL). */
  images?: string[];
  /** Test için enjekte edilebilir; varsayılan global fetch. */
  fetchImpl?: typeof fetch;
}

/** Adres env'i: boşluk, sondaki "/" ve "/v1" atılır (Radar ile aynı normalizasyon). */
function normalizedBaseUrl(envName: "CODEX_BASE_URL" | "OMNIROUTE_BASE_URL"): string {
  return process.env[envName]?.trim().replace(/\/+$/, "").replace(/\/v1$/, "") || "";
}

function anthropicKey(): string {
  return process.env.ANTHROPIC_API_KEY?.trim() ?? "";
}

/**
 * Tanımlı sağlayıcılar, öncelik sırasıyla (omniroute → codex → anthropic).
 * Görselli istekte codex önce: ücretsiz ağ geçidi görsel göremeyen bir modele düşebilir.
 */
function configuredProviders(withImages = false): TextAiProvider[] {
  const omniroute: TextAiProvider[] = normalizedBaseUrl("OMNIROUTE_BASE_URL") ? ["omniroute"] : [];
  const codex: TextAiProvider[] = normalizedBaseUrl("CODEX_BASE_URL") ? ["codex"] : [];
  const anthropic: TextAiProvider[] = anthropicKey() ? ["anthropic"] : [];
  return withImages ? [...codex, ...omniroute, ...anthropic] : [...omniroute, ...codex, ...anthropic];
}

export function isTextAiConfigured(): boolean {
  return configuredProviders().length > 0;
}

export function textAiProviderName(): TextAiProvider | null {
  return configuredProviders()[0] ?? null;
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

interface OpenAiCompatTarget {
  /** Hata mesajı başı ("OmniRoute" / "Codex"). */
  label: string;
  baseUrl: string;
  model: string;
  /** Doluysa Bearer başlığı gider. */
  apiKey?: string;
}

function openAiContent(opts: GenerateTextOptions) {
  if (!opts.images?.length) return opts.prompt;
  return [
    { type: "text", text: opts.prompt },
    ...opts.images.map((url) => ({ type: "image_url", image_url: { url } })),
  ];
}

async function generateViaOpenAiCompat(opts: GenerateTextOptions, t: OpenAiCompatTarget): Promise<string> {
  const doFetch = opts.fetchImpl ?? fetch;
  const res = await doFetch(`${t.baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t.apiKey ? { Authorization: `Bearer ${t.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: t.model,
      max_tokens: opts.maxTokens,
      stream: false,
      messages: [{ role: "user", content: openAiContent(opts) }],
    }),
    signal: AbortSignal.timeout(OPENAI_COMPAT_TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${t.label} hatası ${res.status}: ${body.slice(0, ERROR_BODY_MAX)}`);
  }
  const json = (await res.json()) as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] };
  if (json.choices?.[0]?.finish_reason === "length") throw new Error(`${t.label} yanıtı yarıda kesildi (token sınırı)`);
  const text = contentToText(json.choices?.[0]?.message?.content).trim();
  if (!text) throw new Error(`${t.label} boş yanıt döndü`);
  return text;
}

function anthropicContent(opts: GenerateTextOptions): Anthropic.MessageParam["content"] {
  if (!opts.images?.length) return opts.prompt;
  const images = opts.images.map((url): Anthropic.ImageBlockParam => {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(url);
    if (!m) throw new Error("Görsel base64 data URL olmalı");
    return { type: "image", source: { type: "base64", media_type: m[1] as "image/jpeg", data: m[2] } };
  });
  return [...images, { type: "text", text: opts.prompt }];
}

async function generateViaAnthropic(opts: GenerateTextOptions, apiKey: string): Promise<string> {
  const client = new Anthropic({ apiKey, timeout: ANTHROPIC_TIMEOUT_MS, maxRetries: 1 });
  const res = await client.messages.create({
    model: opts.anthropicModel,
    max_tokens: opts.maxTokens,
    messages: [{ role: "user", content: anthropicContent(opts) }],
  });
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

/** Sağlayıcıya göre tek çağrı; anahtar/adres env'den burada okunur. */
function runProvider(provider: TextAiProvider, opts: GenerateTextOptions): Promise<string> {
  if (provider === "codex") {
    return generateViaOpenAiCompat(opts, { label: "Codex", baseUrl: normalizedBaseUrl("CODEX_BASE_URL"), model: CODEX_MODEL });
  }
  if (provider === "omniroute") {
    return generateViaOpenAiCompat(opts, {
      label: "OmniRoute",
      baseUrl: normalizedBaseUrl("OMNIROUTE_BASE_URL"),
      model: process.env.OMNIROUTE_MODEL?.trim() || DEFAULT_OMNIROUTE_MODEL,
      apiKey: process.env.OMNIROUTE_API_KEY?.trim(),
    });
  }
  return generateViaAnthropic(opts, anthropicKey());
}

export async function generateText(opts: GenerateTextOptions): Promise<string> {
  const providers = configuredProviders(Boolean(opts.images?.length));
  if (providers.length === 0) {
    throw new Error("Metin yapay zekası tanımlı değil (OMNIROUTE_BASE_URL veya ANTHROPIC_API_KEY)");
  }
  for (let i = 0; i < providers.length; i++) {
    try {
      return await runProvider(providers[i], opts);
    } catch (err) {
      if (i === providers.length - 1) throw err;
      console.warn(
        `[text-llm] ${providers[i]} başarısız, ${providers[i + 1]} sağlayıcısına geçiliyor:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }
  throw new Error("unreachable");
}
