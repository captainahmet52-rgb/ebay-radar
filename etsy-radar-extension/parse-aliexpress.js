(function () {
  "use strict";
  const CURRENCIES = { "₺": "TRY", "TL": "TRY", "TRY": "TRY", "US $": "USD", "US$": "USD", "$": "USD", "USD": "USD", "€": "EUR", "EUR": "EUR", "£": "GBP", "GBP": "GBP" };
  const SYMBOL = "(US ?\\$|\\$|USD|₺|TL|TRY|€|EUR|£|GBP)";
  const PRICE_BEFORE = new RegExp(`^${SYMBOL} ?(\\d[\\d.,]*)$`);
  const PRICE_AFTER = new RegExp(`^(\\d[\\d.,]*) ?${SYMBOL}$`);
  const SOLD = /^(\d[\d.,]*) ?(k|m|b|bin)?\+? ?(satıldı|sold)$/i;
  const CARDS = 'a.search-card-item[href*="/item/"]';
  function text(el) { return el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : ""; }
  function parseNumber(s) {
    const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
    if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
    else s = s.replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  function cardsOf(doc) {
    const cards = Array.from(doc.querySelectorAll(CARDS));
    return cards.length ? cards : Array.from(doc.querySelectorAll('a[href*="/item/"]'));
  }
  // Sınırlar sunucu şemasıyla aynı: tek bozuk alan bütün isteği 400 yapıp eklentiyi durdurur.
  function parseSearch(doc) {
    const seen = new Set(), items = [];
    for (const card of cardsOf(doc)) {
      const productId = ((card.getAttribute("href") || "").match(/\/item\/(\d+)/) || [])[1];
      const title = text(card.querySelector("h3")).slice(0, 300);
      if (!productId || !/^\d{6,20}$/.test(productId) || !title || seen.has(productId)) continue;
      let imageUrl = Array.from(card.querySelectorAll("img")).flatMap((img) => [img.getAttribute("src"), img.getAttribute("data-src")])
        .find((src) => src && /alicdn\.com|aliexpress-media\.com/.test(src)) || null;
      if (imageUrl && imageUrl.startsWith("//")) imageUrl = `https:${imageUrl}`;
      if (imageUrl && (imageUrl.length > 500 || !/^https:\/\/[a-z0-9.-]+\.(alicdn|aliexpress-media)\.com\//.test(imageUrl))) imageUrl = null;
      let price = null, currency = null, soldCount = null;
      for (const el of Array.from(card.querySelectorAll("*"))) {
        const value = text(el);
        if (price === null) {
          const before = value.match(PRICE_BEFORE), after = before ? null : value.match(PRICE_AFTER);
          const n = before || after ? parseNumber(before ? before[2] : after[1]) : null;
          if (n !== null && n <= 1e7) { price = n; currency = CURRENCIES[before ? before[1] : after[2]]; }
        }
        if (soldCount === null) {
          const sold = value.match(SOLD);
          const n = sold ? parseNumber(sold[1]) : null;
          const unit = sold && sold[2] ? sold[2].toLowerCase() : "";
          if (n !== null) { const total = Math.round(n * (unit === "m" ? 1000000 : unit ? 1000 : 1)); if (total <= 2000000000) soldCount = total; }
        }
      }
      seen.add(productId);
      items.push({ productId, title, imageUrl, price, currency, soldCount });
      if (items.length === 60) break;
    }
    return items;
  }
  const firstNumber = (value) => { const m = value.match(/\d[\d.,]*/); return m ? Number(m[0].replace(/[.,]/g, "")) : null; };
  // null: ürün sayfası yüklenmedi ya da yorum sayısı okunamadı.
  function parseReview(doc) {
    const counter = doc.querySelector('[class*="reviewer--reviews--"]');
    if (!counter) {
      const loaded = doc.querySelector('h1[data-pl="product-title"], [class*="reviewer--sold--"], [class*="price--current"]');
      return loaded ? { rating: null, reviewCount: 0, photoReviewCount: 0 } : null;
    }
    const reviewCount = firstNumber(text(counter));
    if (reviewCount === null) return null;
    const value = text(doc.querySelector('[class*="reviewer--rating--"]')).replace(/\s/g, "").replace(",", ".");
    const rating = value && Number(value) >= 0 && Number(value) <= 5 ? Number(value) : null;
    const photo = Array.from(doc.querySelectorAll('[class*="filter--filterItem--"]')).find((el) => el.querySelector('[class*="comet-icon-photo"]'));
    const count = photo ? text(photo).match(/\((\d[\d.,]*)\)/) : null;
    return { rating, reviewCount, photoReviewCount: count ? firstNumber(count[1]) : reviewCount ? null : 0 };
  }
  function isBlocked(doc) {
    const location = doc.location || {};
    if (/\/punish/.test(location.pathname || "") || /^login\./.test(location.hostname || "")) return true;
    if (doc.querySelector('#nocaptcha, .nc_wrapper, #baxia-punish, iframe[src*="punish"]')) return true;
    const pattern = /captcha|slide to verify|unusual traffic/i;
    if (pattern.test(doc.title || "")) return true;
    return !cardsOf(doc).length && pattern.test(doc.body ? (doc.body.innerText || doc.body.textContent || "") : "");
  }
  globalThis.LeanAliParse = { parseSearch, parseReview, isBlocked };
})();
