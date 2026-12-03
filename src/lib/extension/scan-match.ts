// Amazon "Siparişlerim" taraması → eBay siparişi eşleştirme (saf, test edilebilir).
//
// Eklenti Amazon sipariş listesini okuyup gönderir; burada her Amazon siparişi
// bekleyen bir eBay siparişine bağlanır ve takip sayfası açılacak olanlar
// "trackingTasks" olarak geri döner.
//
// Eşleştirme kuralları (yanlış bağlamak, hiç bağlamamaktan KÖTÜ — takip yanlış
// alıcıya gider; o yüzden şüpheli durumda bağlanmaz):
//   1. Doğrudan: eBay siparişinde kayıtlı amazonOrderId aynıysa.
//   2. Kanıtla: amazonOrderId'siz sipariş için ASIN aynı + alıcı adı aynı +
//      (adreste posta kodu okunabildiyse) posta kodu aynı + Amazon siparişi eBay
//      siparişinden önce verilmemiş. Elle verilen siparişler de böyle yakalanır.
//   3. Birden çok aday eşleşirse (aynı alıcıya aynı ürün iki kez) BAĞLANMAZ,
//      "ambiguous" olarak raporlanır.
//   İptal edilmiş Amazon siparişi hiçbir şeye bağlanmaz.

export interface ScannedOrder {
  amazonOrderId: string;
  orderedAt?: string | null;
  shipToName?: string | null;
  addressLines?: string[];
  trackingUrls?: string[];
  delivered?: boolean;
  cancelled?: boolean;
  asins?: string[];
}

export interface CandidateOrder {
  id: string;
  createdAt: Date;
  amazonOrderId: string | null;
  asin: string | null;
  shipToName: string | null;
  shipToZip: string | null;
}

export interface ScanLink {
  orderId: string;
  amazonOrderId: string;
  /** Sunucu yeni öğrendiyse true (amazonOrderId kaydedilmeli) */
  isNew: boolean;
}

export interface TrackingTask {
  orderId: string;
  amazonOrderId: string;
  trackingUrl: string;
  delivered: boolean;
}

export interface ScanMatchResult {
  links: ScanLink[];
  trackingTasks: TrackingTask[];
  ambiguous: string[]; // birden çok adaya uyan Amazon sipariş no'ları
}

/** Ölçek/zaman toleransı: Amazon tarihi gün hassasiyetinde, saat dilimi farkı payı */
const ORDER_DATE_SLACK_MS = 36 * 60 * 60 * 1000;

export function normalizeName(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function zip5(zip: string | null | undefined): string | null {
  const m = /\b(\d{5})(?:-\d{4})?\b/.exec(zip ?? "");
  return m ? m[1] : null;
}

/** Adres satırlarında geçen posta kodları (ABD 5 hane; diğer ülkeler için ham satır) */
function addressZips(lines: string[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const l of lines ?? []) {
    for (const m of l.matchAll(/\b(\d{5})(?:-\d{4})?\b/g)) out.add(m[1]);
  }
  return out;
}

/** Yalnız Amazon alan adlarındaki https takip sayfaları açılır (eklenti başka siteye gitmesin). */
export function isAmazonTrackingUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      /^(www\.)?amazon\.(com|co\.uk|de|ca|fr|it|es|com\.au|com\.tr)$/.test(u.hostname) &&
      (u.pathname.startsWith("/gp/your-account/ship-track") || u.pathname.startsWith("/progress-tracker/package"))
    );
  } catch {
    return false;
  }
}

function evidenceMatch(s: ScannedOrder, c: CandidateOrder): boolean {
  if (!c.asin || !(s.asins ?? []).includes(c.asin)) return false;
  const sName = normalizeName(s.shipToName);
  const cName = normalizeName(c.shipToName);
  if (!sName || !cName || sName !== cName) return false;

  const zips = addressZips(s.addressLines);
  const cZip = zip5(c.shipToZip);
  if (zips.size > 0 && cZip && !zips.has(cZip)) return false;

  const placed = s.orderedAt ? Date.parse(s.orderedAt) : NaN;
  if (Number.isFinite(placed) && placed < c.createdAt.getTime() - ORDER_DATE_SLACK_MS) return false;
  return true;
}

export function matchScan(scanned: ScannedOrder[], candidates: CandidateOrder[]): ScanMatchResult {
  const links: ScanLink[] = [];
  const ambiguous: string[] = [];
  const usedOrders = new Set<string>();
  const byAmazonId = new Map(candidates.filter((c) => c.amazonOrderId).map((c) => [c.amazonOrderId as string, c]));
  const linkedScan = new Map<string, ScannedOrder>(); // orderId → scanned

  const live = scanned.filter((s) => !s.cancelled);

  // 1) Doğrudan eşleşmeler önce — kanıt eşleşmesi bunları çalmasın
  for (const s of live) {
    const c = byAmazonId.get(s.amazonOrderId);
    if (!c || usedOrders.has(c.id)) continue;
    usedOrders.add(c.id);
    links.push({ orderId: c.id, amazonOrderId: s.amazonOrderId, isNew: false });
    linkedScan.set(c.id, s);
  }

  // 2) Kanıtla eşleşme: yalnız Amazon no'su olmayan adaylar
  const knownAmazonIds = new Set(byAmazonId.keys());
  const open = candidates.filter((c) => !c.amazonOrderId);
  for (const s of live) {
    if (knownAmazonIds.has(s.amazonOrderId)) continue; // başka siparişe ait
    const hits = open.filter((c) => !usedOrders.has(c.id) && evidenceMatch(s, c));
    if (hits.length === 1) {
      usedOrders.add(hits[0].id);
      links.push({ orderId: hits[0].id, amazonOrderId: s.amazonOrderId, isNew: true });
      linkedScan.set(hits[0].id, s);
    } else if (hits.length > 1) {
      ambiguous.push(s.amazonOrderId);
    }
  }

  // 3) Takip görevleri: bağlanan her sipariş için ilk geçerli takip sayfası
  const trackingTasks: TrackingTask[] = [];
  for (const link of links) {
    const s = linkedScan.get(link.orderId);
    const url = (s?.trackingUrls ?? []).find(isAmazonTrackingUrl);
    if (!s || !url) continue;
    trackingTasks.push({ orderId: link.orderId, amazonOrderId: link.amazonOrderId, trackingUrl: url, delivered: Boolean(s.delivered) });
  }

  return { links, trackingTasks, ambiguous };
}
