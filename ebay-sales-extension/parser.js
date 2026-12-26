// eBay "Item Purchase History" ayrıştırıcısı — SAF (DOM yok). Hem servis çalışanı (importScripts)
// hem testler (tests/ebay-sales-parser.test.ts) kullanır; globalThis.LeanEbayParser'a yazar.
//
// Gerçek sayfa (US, 2026-12-20'de doğrulandı): tek tablo `table.app-table__table`; başlıklar
// ["User ID","Variation","Buy it now price","Quantity","Date of purchase"] (varyasyonsuzda Variation yok).
// UK sayfası (ebay.co.uk) GERÇEK VERİDE GÖRÜLMEDİ: aynı düzen, £ fiyat, GMT/BST saat dilimi varsayıldı.
// User ID (alıcı) sütunu hiç okunmaz; sütunlar BAŞLIĞA göre bulunur, sıraya güvenilmez.
(function () {
  const WINDOW_DAYS = 90;
  const MAX_ROWS = 2000;
  // Saat dilimi → UTC'ye uzaklık (saat). Bilinmeyen dilim = okunamadı (tahmin yok).
  const TZ_HOURS = { PST: -8, PDT: -7, GMT: 0, BST: 1 };
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const DAY_MS = 86400000;
  const GAP_MIN_MS = 90_000;
  const GAP_MAX_MS = 210_000;
  const SLOW_GAP_MIN_MS = 240_000;
  const SLOW_GAP_MAX_MS = 420_000;
  const SLOW_CHANCE = 0.12;
  const BREAK_MIN_MS = 8 * 60_000;
  const BREAK_MAX_MS = 15 * 60_000;
  const BREAK_EVERY_MIN = 12;
  const BREAK_EVERY_MAX = 20;
  const randInt = (rnd, min, max) => min + Math.floor(rnd() * (max - min + 1));
  function nextGapMs({ doneSinceBreak, breakAt }, rnd = Math.random) {
    if (doneSinceBreak >= breakAt) return { ms: randInt(rnd, BREAK_MIN_MS, BREAK_MAX_MS), isBreak: true, nextBreakAt: randInt(rnd, BREAK_EVERY_MIN, BREAK_EVERY_MAX) };
    const slow = rnd() < SLOW_CHANCE;
    return { ms: randInt(rnd, slow ? SLOW_GAP_MIN_MS : GAP_MIN_MS, slow ? SLOW_GAP_MAX_MS : GAP_MAX_MS), isBreak: false, nextBreakAt: breakAt };
  }

  // "19 Dec 2026 at 4:24:07am PST" ya da "Dec 19, 2026 at 4:24:07am PST" → ISO (UTC); okunamazsa null
  const DATE_RE = new RegExp(
    "^(?:(\\d{1,2})\\s+([A-Za-z]{3,9})\\.?,?\\s+(\\d{4})|([A-Za-z]{3,9})\\.?\\s+(\\d{1,2}),?\\s+(\\d{4}))" +
      "(?:\\s+at)?\\s+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?\\s*([ap]m)?\\s+([A-Za-z]{2,5})$",
    "i"
  );

  function parseEbayDate(text) {
    const m = DATE_RE.exec(String(text || "").replace(/\s+/g, " ").trim());
    if (!m) return null;
    const day = Number(m[1] || m[5]);
    const year = Number(m[3] || m[6]);
    const monthIdx = MONTHS.indexOf(String(m[2] || m[4]).slice(0, 3).toLowerCase());
    let hour = Number(m[7]);
    const min = Number(m[8]);
    const sec = Number(m[9] || 0);
    const ap = m[10] ? m[10].toLowerCase() : null;
    const tz = TZ_HOURS[m[11].toUpperCase()];
    if (monthIdx < 0 || tz === undefined || min > 59 || sec > 59) return null;
    if (ap) {
      if (hour < 1 || hour > 12) return null;
      hour = (hour % 12) + (ap === "pm" ? 12 : 0); // 12am → 0, 12pm → 12
    } else if (hour > 23) return null;
    // 31 Feb gibi taşan günleri reddet
    const chk = new Date(Date.UTC(year, monthIdx, day));
    if (chk.getUTCMonth() !== monthIdx || chk.getUTCDate() !== day) return null;
    const d = new Date(Date.UTC(year, monthIdx, day, hour - tz, min, sec));
    return d.toISOString();
  }

  // "US $8.99" / "£8.99" / "$1,234.50" → sayı; "Sold as a special offer" ve sayı içermeyen her şey → null
  function parsePrice(text) {
    const t = String(text || "");
    if (/special offer/i.test(t)) return null;
    const m = /(\d[\d,]*(?:\.\d+)?)/.exec(t);
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }

  // "1" / "1,234" → tam sayı >= 1; aksi halde null (uydurma yok)
  function parseQty(text) {
    const t = String(text || "").trim();
    if (!/^\d{1,3}(,\d{3})*$|^\d+$/.test(t)) return null;
    const n = Number(t.replace(/,/g, ""));
    return Number.isSafeInteger(n) && n >= 1 ? n : null;
  }

  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();

  function findColumns(headers) {
    const h = headers.map((x) => norm(x).toLowerCase());
    const idx = (re) => h.findIndex((x) => re.test(x));
    return {
      variation: idx(/^variation/),
      price: idx(/price/),
      qty: idx(/^(quantity|qty)/),
      date: idx(/date of purchase|purchase date|^date/),
    };
  }

  /**
   * table: { headers: string[], rows: string[][], noPurchases?: boolean } (noPurchases: sayfada "No purchases have been made." var) (User ID hücresi boş/atlanmış olabilir).
   * Döner: { ok: true, result: { state, sales } } ya da { ok: false, error } (sebep kısa; sayfa metni YOK).
   * Tek bozuk satır = tüm sayfa okunamadı (eksik/uydurma sayı göndermemek için).
   */
  function parseHistory(table, nowMs) {
    const now = typeof nowMs === "number" ? nowMs : Date.now();
    const headers = (table && table.headers) || [];
    // Veri satırı yoksa: yalnız sayfa "No purchases have been made." diyorsa none; metin yoksa yarım yüklenmiş olabilir → okunamadı
    if (!((table && table.rows) || []).some((r) => r.some((c) => norm(c)))) {
      return table && table.noPurchases ? { ok: true, result: { state: "none", sales: [] } } : { ok: false, error: "tablo boş, satış yok metni görülmedi" };
    }
    const cols = findColumns(headers);
    if (cols.qty < 0 || cols.date < 0) return { ok: false, error: "tablo başlıkları tanınmadı" };
    const need = Math.max(cols.qty, cols.date, cols.price, cols.variation) + 1;
    const sales = [];
    for (const row of (table && table.rows) || []) {
      if (!row.some((c) => norm(c))) continue; // tamamen boş satır
      if (row.length < need) return { ok: false, error: "satır eksik hücreli" };
      const at = parseEbayDate(row[cols.date]);
      if (!at) return { ok: false, error: "tarih ya da saat dilimi okunamadı" };
      const qty = parseQty(row[cols.qty]);
      if (qty === null) return { ok: false, error: "adet okunamadı" };
      if (Date.parse(at) < now - WINDOW_DAYS * DAY_MS) continue; // 90 günden eski
      const variation = cols.variation >= 0 ? norm(row[cols.variation]).slice(0, 300) || null : null;
      sales.push({ at, qty, price: cols.price >= 0 ? parsePrice(row[cols.price]) : null, variation });
    }
    sales.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    // shortcut: 2000'den fazla satırda en yeniler tutulur (sözleşme sınırı); gerekirse sayfalama eklenir
    return { ok: true, result: { state: "ok", sales: sales.slice(0, MAX_ROWS) } };
  }

  // Satıcı sayfasında farklı ürünler çoğu kez aynı kelimelerle başlar: yalnız itemId birleştirir, 240 ürün döner
  function groupSoldCards(cards, seller) {
    const groups = [];
    const byId = new Map();
    const byTitle = new Map();
    for (const card of (Array.isArray(cards) ? cards : []).slice(0, 240)) {
      const itemId = String(card && card.itemId || "");
      const title = norm(card && card.title).replace(/New Listing|Opens in a new window or tab/gi, "").trim();
      if (!/^\d{9,15}$/.test(itemId) || itemId === "123456" || title.length < 8 || /^shop on ebay$/i.test(title)) continue;
      const titleKey = seller ? itemId : title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).slice(0, 6).join(" ");
      let group = byId.get(itemId) || byTitle.get(titleKey);
      if (!group) {
        group = { itemId, title, price: card.price == null ? null : card.price, sold: 0 };
        groups.push(group);
      } else if (group.price == null && card.price != null) group.price = card.price;
      group.sold++;
      byId.set(itemId, group);
      byTitle.set(titleKey, group);
    }
    return groups.sort((a, b) => b.sold - a.sold).slice(0, seller ? 240 : 60);
  }

  const SELLER_WINDOW_DAYS = 30;

  // Kart metni: "Sold Dec 25, 2026" (US) / "Sold 25 Dec 2026" (UK) → gün (UTC ms); okunamaz/gelecek → null
  function parseSoldDate(text, nowMs) {
    const m = /^Sold\s+(?:(\d{1,2})\s+([A-Za-z]{3,9})|([A-Za-z]{3,9})\s+(\d{1,2})),?\s+(\d{4})$/i.exec(norm(text));
    if (!m) return null;
    const day = Number(m[1] || m[4]);
    const month = MONTHS.indexOf((m[2] || m[3]).slice(0, 3).toLowerCase());
    const t = Date.UTC(Number(m[5]), month, day);
    const chk = new Date(t);
    // +1 gün: saat dilimi farkı
    if (month < 0 || chk.getUTCMonth() !== month || chk.getUTCDate() !== day || t > nowMs + DAY_MS) return null;
    return t;
  }

  // sellerNowMs verilirse (satıcı sayfası) yalnız son 30 günde satılan kartlar sayılır
  function parseSoldSearch(input, sellerNowMs) {
    const s = input || {};
    if (s.noResults) return { ok: true, result: { state: "none", total: s.total == null ? null : s.total, items: [] } };
    if (!Array.isArray(s.cards) || s.cards.length === 0) return { ok: false, error: "arama kartı bulunamadı" };
    let cards = s.cards;
    if (typeof sellerNowMs === "number") {
      const dated = cards.map((card) => ({ card, t: parseSoldDate(card.soldText, sellerNowMs) })).filter((x) => x.t !== null);
      if (!dated.length) return { ok: false, error: "satış tarihi okunamadı" };
      const today = Math.floor(sellerNowMs / DAY_MS) * DAY_MS;
      cards = dated.filter((x) => x.t >= today - SELLER_WINDOW_DAYS * DAY_MS).map((x) => x.card);
      if (!cards.length) return { ok: true, result: { state: "none", total: s.total == null ? null : s.total, items: [] } };
    }
    return { ok: true, result: { state: "ok", total: s.total == null ? null : s.total, items: groupSoldCards(cards, typeof sellerNowMs === "number") } };
  }

  /**
   * Sayfa türü (DOM'suz özetten): "captcha" | "signin" | "history" | "unknown".
   * snap: { url, title, heading, hasTable, bodyHead (küçük harf; tablo yokken ilk ~1500 karakter) }
   */
  function classifyPage(snap) {
    const s = snap || {};
    let host = "";
    let path = "";
    try {
      const u = new URL(s.url);
      host = u.hostname.toLowerCase();
      path = u.pathname.toLowerCase();
    } catch {
      /* adres okunamadı */
    }
    const title = String(s.title || "").toLowerCase();
    if (/\/splashui\//.test(path) || /captcha/.test(path) || /pardon our interruption/.test(title) || /pardon our interruption|verify yourself|are you a (human|robot)|confirm you are (a )?human/.test(String(s.bodyHead || ""))) return "captcha";
    if (/^signin\./.test(host) || /\/signin|\/ws\/ebayisapi\.dll/.test(path) || (!s.hasTable && /^(sign in|sign-in|log in)\b|sign in or register|\bsign in to your/.test(title))) return "signin";
    if (s.hasTable || /item purchase history/i.test(String(s.heading || "")) || /item purchase history/.test(title)) return "history";
    return "unknown";
  }

  globalThis.LeanEbayParser = { parseEbayDate, parsePrice, parseQty, parseHistory, groupSoldCards, parseSoldDate, parseSoldSearch, classifyPage, nextGapMs, WINDOW_DAYS, MAX_ROWS };
})();
