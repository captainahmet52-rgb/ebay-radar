// AliExpress sonuçlarını aranan ürün türüne göre sıralar.

interface Search {
  words: string[];
  siblings: string[][];
}

export function plainTitle(title: string): string {
  return title
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function typeFit(title: string, search: Search): number {
  const text = ` ${plainTitle(title)} `;
  const has = (words: string[]) => words.some((word) => text.includes(` ${word}`));
  if (!has(search.words)) return 0;
  // Parti seti gibi karışık paket, tür adını yalnız listede sayar.
  return search.siblings.filter(has).length >= 2 ? 1 : 2;
}

export function rankItems<T extends { title: string; soldCount: number | null; position: number }>(items: T[], search: Search): T[] {
  return [...items].sort((a, b) =>
    typeFit(b.title, search) - typeFit(a.title, search)
    || (b.soldCount ?? -1) - (a.soldCount ?? -1)
    || a.position - b.position);
}
