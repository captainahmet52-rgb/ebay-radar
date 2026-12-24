(function () {
  "use strict";
  function text(el) { return el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : ""; }
  function cardsOf(doc) { return Array.from(doc.querySelectorAll('a[href*="detail.1688.com/offer/"]')); }
  function imageOf(card) {
    let url = card.querySelector('img[class*="mainImg--"]')?.getAttribute("src") || "";
    if (url.startsWith("//")) url = `https:${url}`;
    return url.length <= 500 && /^https:\/\/[a-z0-9.-]+\.(alicdn|aliexpress-media)\.com\//.test(url) ? url : null;
  }
  function priceOf(card) {
    const match = text(card.querySelector('[class*="priceItem--"]')).replace(/\s+/g, "").match(/^[¥￥](\d+(?:\.\d+)?)$/);
    const price = match ? Number(match[1]) : null;
    return price !== null && price <= 1e7 ? price : null;
  }
  // "1.2万+件" = 12000; 万 yoksa nokta ve virgül binlik ayırıcıdır ("40.000'den fazla ürün").
  function soldOf(card) {
    for (const el of Array.from(card.querySelectorAll('[class*="priceRow--"] [class*="descText--"]'))) {
      const value = text(el);
      const count = /件|ürün/i.test(value) && value.match(/(\d[\d.,]*)\s*(万)?/);
      if (!count) continue;
      const sold = count[2] ? Math.round(parseFloat(count[1].replace(/,/g, "")) * 10000) : Number(count[1].replace(/[.,]/g, ""));
      return Number.isFinite(sold) && sold <= 2000000000 ? sold : null;
    }
    return null;
  }
  // Sınırlar sunucu şemasıyla aynı: tek bozuk alan bütün isteği düşürmesin.
  function parseSearch(doc) {
    const seen = new Set(), items = [];
    for (const card of cardsOf(doc)) {
      const productId = ((card.getAttribute("href") || "").match(/\/offer\/(\d{6,20})\.html/) || [])[1];
      const title = text(card.querySelector('[class*="titleText--"]')).slice(0, 300);
      if (!productId || !title || seen.has(productId)) continue;
      const price = priceOf(card);
      seen.add(productId);
      items.push({ productId, title, imageUrl: imageOf(card), price, currency: price === null ? null : "CNY", soldCount: soldOf(card) });
      if (items.length === 60) break;
    }
    return items;
  }
  function isBlocked(doc) {
    const loc = doc.location || {};
    if (/^login\./.test(loc.hostname || "") || /\/punish/.test(loc.pathname || "") || doc.querySelector('#nocaptcha, .nc_wrapper, #baxia-punish, iframe[src*="punish"]')) return true;
    return !cardsOf(doc).length && /captcha|slide to verify|unusual traffic|验证码|滑块|请登录|密码登录/i.test(`${doc.title || ""} ${doc.body ? doc.body.innerText || doc.body.textContent || "" : ""}`);
  }
  globalThis.Lean1688Parse = { parseSearch, isBlocked };
})();
