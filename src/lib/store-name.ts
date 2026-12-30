/** Ekranda gösterilen mağaza adı: alıcının gördüğü ad, henüz okunmadıysa eBay'in iç kodu. */
export function storeName(a: { ebayUserId: string; ebayUsername?: string | null }): string {
  return a.ebayUsername || a.ebayUserId;
}
