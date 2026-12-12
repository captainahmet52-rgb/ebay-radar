// "Eklentiler ana kaynak" modunu açmadan önce güvenlik kontrolü (saf, test edilebilir).
// ScrapingBee yedeğe düşünce stok kontrolünü eklentiler yapar; kapasite/çevrimiçi eklenti
// yoksa ürünlere bakılmaz → 24 saat kuralı bozulur. Ürünü olan her pazar yeterli olmalı.

export interface PrimaryMarketCheck {
  market: string;
  products: number;
  enough: boolean;
  onlineStockAgents: number;
}

/** Açmayı engelleyen pazarların Türkçe açıklamaları; boşsa açılabilir. */
export function scannerPrimaryBlockers(markets: PrimaryMarketCheck[]): string[] {
  const blockers: string[] = [];
  for (const m of markets) {
    if (m.products <= 0) continue;
    if (m.onlineStockAgents <= 0) {
      blockers.push(`${m.market}: çevrimiçi stok eklentisi yok (${m.products} ürün bakılamaz)`);
    } else if (!m.enough) {
      blockers.push(`${m.market}: kapasite yetmiyor (${m.products} ürün için daha fazla eklenti lazım)`);
    }
  }
  return blockers;
}
