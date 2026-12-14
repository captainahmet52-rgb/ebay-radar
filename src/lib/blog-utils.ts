import type { BlogPost } from "@/content/blog/types";

const TR_MAP: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };

/** Başlıktan bağlantı kimliği üretir (Türkçe karakterler sadeleştirilir). */
export function slugifyHeading(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (c) => TR_MAP[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Yazının görünür metnindeki toplam kelime sayısı. */
export function countPostWords(post: BlogPost): number {
  const parts: string[] = [post.title, post.intro];
  for (const s of post.sections) {
    parts.push(s.heading, ...s.paragraphs, ...(s.bullets ?? []), ...(s.steps ?? []));
  }
  return parts.join(" ").split(/\s+/).filter(Boolean).length;
}

/** Dakika cinsinden okuma süresi (dakikada ~200 kelime, en az 1). */
export function readingMinutes(post: BlogPost): number {
  return Math.max(1, Math.round(countPostWords(post) / 200));
}

/** "2026-12-14" → "14 Aralık 2026" */
export function formatPostDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
