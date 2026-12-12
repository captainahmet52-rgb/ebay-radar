// Kaptan AI Yardımcı — yalnız teşhis: sistem anlık görüntüsüne bakar, ne yapılacağını söyler.
// Hiçbir şeyi değiştirmez. Model/istemci deseni projedeki diğer yapay zeka çağrılarıyla aynı
// (listing-copy.ts / buyer-messages.ts): claude-haiku-4-5, @anthropic-ai/sdk, kısa çıktı.
// Telefon/e-posta/anahtar modele gitmez (bkz. assistant-snapshot.ts).

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildSnapshot } from "@/lib/kaptan/assistant-snapshot";
import { istanbulDayStart } from "@/lib/kaptan/sales-core";

const MODEL = "claude-haiku-4-5"; // diğer modüllerle aynı (sahibin maliyet-öncelikli kararı)
const MAX_TOKENS = 1200;
const CLIENT_TIMEOUT_MS = 45_000;
export const DAILY_MESSAGE_LIMIT = 40;
export const CONTEXT_MESSAGES = 20;
export const HISTORY_SHOWN = 50;
export const MESSAGE_MAX_CHARS = 2000;

export const messageSchema = z.object({
  message: z.string().trim().min(1, "Bir şey yaz").max(MESSAGE_MAX_CHARS, `Mesaj en fazla ${MESSAGE_MAX_CHARS} karakter`),
});

export class AssistantError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

export const SYSTEM_PROMPT = [
  "Sen Lean Automation operatör (Kaptan) yardımcısısın. Kaptan teknik biri değil; eklentileri (Chrome'daki tarama eklentileri) ve paneli yönetiyor.",
  "Kısa ve net Türkçe yaz; samimi 'kanka' tonu olur ama saygılı kal.",
  "Teşhisi YALNIZ aşağıdaki SİSTEM ÖZETİ'ne dayandır. Özette olmayan bir şeyi uydurma; emin değilsen neye bakılacağını söyle.",
  "Yapılacakları numaralı adımlarla ver; teknik olmayan biri için yaz (örn. VDS'e uzak masaüstüyle gir, ilgili Chrome profilini aç, amazon sekmesine bak, eklentide 'Başlat'a bas).",
  "Kodu ya da ayarları DEĞİŞTİREMEZSİN; bir şeyi değiştirdiğini ya da yaptığını ASLA söyleme, sadece ne yapılması gerektiğini anlat.",
  "CAPTCHA veya bot korumasını nasıl aşacağını / otomatik çözeceğini ASLA söyleme; CAPTCHA'yı bir insan geçer, eklenti dinlenmeye alınır.",
  "Kişisel veri (telefon, e-posta), şifre, anahtar ya da para tutarı isteme ve yazma.",
].join("\n");

function buildSystem(snapshot: string): string {
  return `${SYSTEM_PROMPT}\n\nSİSTEM ÖZETİ (şu an):\n${snapshot}`;
}

export interface ChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export async function listChat(userId: string): Promise<ChatItem[]> {
  const rows = await prisma.kaptanChatMessage.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: HISTORY_SHOWN,
    select: { id: true, role: true, content: true, createdAt: true },
  });
  return rows
    .reverse()
    .map((r) => ({ id: r.id, role: r.role === "assistant" ? "assistant" : "user", content: r.content, createdAt: r.createdAt.toISOString() }));
}

/** Modele giden bağlam: API ilk mesajın kullanıcıdan olmasını ister. */
export function toModelMessages(history: { role: string; content: string }[], userText: string): { role: "user" | "assistant"; content: string }[] {
  const recent = history.slice(-CONTEXT_MESSAGES).map((m) => ({ role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant", content: m.content }));
  while (recent.length > 0 && recent[0].role !== "user") recent.shift();
  return [...recent, { role: "user", content: userText }];
}

async function callModel(system: string, messages: { role: "user" | "assistant"; content: string }[]): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY tanımlı değil");
  const client = new Anthropic({ apiKey, timeout: CLIENT_TIMEOUT_MS, maxRetries: 1 });
  const res = await client.messages.create({ model: MODEL, max_tokens: MAX_TOKENS, system, messages });
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  if (!text) throw new Error("boş cevap");
  return text;
}

export async function askAssistant(userId: string, text: string, now: Date = new Date()): Promise<{ user: ChatItem; assistant: ChatItem }> {
  const usedToday = await prisma.kaptanChatMessage.count({ where: { userId, role: "user", createdAt: { gte: istanbulDayStart(now) } } });
  if (usedToday >= DAILY_MESSAGE_LIMIT) {
    throw new AssistantError(`Bugünkü ${DAILY_MESSAGE_LIMIT} mesaj hakkın doldu — yarın yine yazabilirsin`, 429);
  }

  const history = await prisma.kaptanChatMessage.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: CONTEXT_MESSAGES,
    select: { role: true, content: true },
  });
  history.reverse();

  let answer: string;
  try {
    const snapshot = await buildSnapshot(now);
    answer = await callModel(buildSystem(snapshot), toModelMessages(history, text));
  } catch (err) {
    // Ayrıntı yalnız sunucu logunda; kullanıcıya sade mesaj. Kişisel veri zaten modele gitmiyor.
    console.error("[kaptan-assistant] cevap üretilemedi:", err instanceof Error ? err.message : "bilinmeyen hata");
    throw new AssistantError("Yardımcı şu an cevap veremiyor, birkaç dakika sonra tekrar dene", 502);
  }

  // Sıra bozulmasın: cevap soruyu 1 ms sonra kaydedilir
  const askedAt = new Date();
  const answeredAt = new Date(askedAt.getTime() + 1);
  const created = await prisma.$transaction([
    prisma.kaptanChatMessage.create({ data: { userId, role: "user", content: text, createdAt: askedAt } }),
    prisma.kaptanChatMessage.create({ data: { userId, role: "assistant", content: answer, createdAt: answeredAt } }),
  ]);
  const toItem = (r: (typeof created)[number], role: "user" | "assistant"): ChatItem => ({
    id: r.id,
    role,
    content: r.content,
    createdAt: r.createdAt.toISOString(),
  });
  return { user: toItem(created[0], "user"), assistant: toItem(created[1], "assistant") };
}
