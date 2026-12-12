// Mesajlar sayfası — SAF yardımcılar: elle cevap doğrulama + konuşma gruplama.
// eBay mesaj kuralı: eBay dışı iletişim (link, e-posta, telefon) yasak → hesap riski; elle yazılan
// cevapta da engellenir.
import { z } from "zod";

export const MANUAL_REPLY_MAX = 1000;
export const MESSAGES_WINDOW_DAYS = 30;
export const REPLY_RATE_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 } as const;

const OFF_PLATFORM = /(https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}|\+?\d[\d\s().-]{8,}\d)/i;

export const ReplyBody = z.object({
  id: z.string().min(1).max(64),
  body: z.string().transform((s) => s.trim()).pipe(z.string().min(1, "Mesaj boş olamaz").max(MANUAL_REPLY_MAX, `En fazla ${MANUAL_REPLY_MAX} karakter`)),
});

/** null = sorun yok; aksi halde kullanıcıya gösterilecek Türkçe neden. */
export function offPlatformProblem(text: string): string | null {
  return OFF_PLATFORM.test(text)
    ? "eBay mesajında link, e-posta veya telefon paylaşmak yasak (hesabın risk altına girer). Bunları çıkar."
    : null;
}

/** Cevaplanabilir mi? Yalnız Trading mesajları (itemId + alıcı adı + gerçek mesaj kimliği) ve henüz cevaplanmamış. */
export function canReplyTo(m: { messageId: string; itemId: string | null; sender: string | null; status: string }): boolean {
  return !m.messageId.startsWith("inquiry:") && !!m.itemId && !!m.sender && m.status !== "replied";
}

export interface ThreadMessage {
  id: string;
  sender: string | null;
  itemId: string | null;
  createdAt: string;
}

export interface Thread<T extends ThreadMessage> {
  key: string;
  sender: string | null;
  itemId: string | null;
  messages: T[];
  lastAt: string;
}

/** Alıcı + ürün bazında gruplar; konuşmalar en son mesaja göre, mesajlar eskiden yeniye. */
export function groupThreads<T extends ThreadMessage>(items: T[]): Thread<T>[] {
  const map = new Map<string, Thread<T>>();
  for (const m of items) {
    const key = `${m.sender ?? "?"}|${m.itemId ?? "?"}`;
    const t = map.get(key) ?? { key, sender: m.sender, itemId: m.itemId, messages: [], lastAt: m.createdAt };
    t.messages.push(m);
    if (m.createdAt > t.lastAt) t.lastAt = m.createdAt;
    map.set(key, t);
  }
  const threads = Array.from(map.values());
  for (const t of threads) t.messages.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  return threads.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}
