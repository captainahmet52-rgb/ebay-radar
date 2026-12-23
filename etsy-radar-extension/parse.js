(function () {
  "use strict";
  function parseMoney(value) {
    if (!value) return null;
    let s = String(value).replace(/[^\d.,-]/g, "");
    if (!s || !/\d/.test(s)) return null;
    const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
    if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (comma >= 0) s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  function parseCount(value) {
    if (value == null) return null;
    const s = String(value).trim().toLowerCase().replace(/[()\s]/g, "").replace(/,/g, "");
    const m = s.match(/^([\d.]+)([km])?$/);
    if (!m) return null;
    const n = Number(m[1]) * (m[2] === "k" ? 1000 : m[2] === "m" ? 1000000 : 1);
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  function text(el) { return el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : ""; }
  function parseSearch(doc) {
    const seen = new Set(), listings = [];
    for (const card of Array.from(doc.querySelectorAll(".v2-listing-card"))) {
      const listingId = String(card.getAttribute("data-listing-id") || "").trim();
      const title = text(card.querySelector("h3") || card.querySelector("h2"));
      const cardText = text(card);
      if (!listingId || !title || /digital download/i.test(cardText) || seen.has(listingId)) continue;
      const seller = text(card.querySelector("[data-seller-name-container]"));
      const shopMatch = seller.match(/from\s+shop\s+([A-Za-z0-9]+)/i) || seller.match(/\bBy\s+([A-Za-z0-9]+)/i);
      if (!shopMatch) continue;
      const value = text(card.querySelector(".currency-value"));
      const symbol = text(card.querySelector(".currency-symbol"));
      const currencies = { "TL": "TRY", "₺": "TRY", "$": "USD", "US$": "USD", "£": "GBP", "€": "EUR", "CA$": "CAD", "A$": "AUD", "AU$": "AUD" };
      const img = Array.from(card.querySelectorAll("img")).map((i) => i.getAttribute("src") || "").find((src) => /^https:\/\/i\.etsystatic\.com\//i.test(src));
      const ratingEl = card.querySelector("clg-static-review-stars");
      const rating = ratingEl ? parseMoney(ratingEl.getAttribute("rating")) : null;
      const reviewEl = card.querySelector("[review-count-text]");
      const reviewCount = reviewEl ? parseCount(reviewEl.getAttribute("review-count-text")) : null;
      seen.add(listingId);
      listings.push({ listingId, title, price: parseMoney(value), currency: currencies[symbol] || null, imageUrl: img || null, shopName: shopMatch[1], rating, reviewCount, bestseller: /bestseller/i.test(cardText), popular: /popular now/i.test(cardText), isAd: /^\s*Ad\b|Ad\s*[・·]?\s*from\s+shop/i.test(seller) });
      if (listings.length >= 100) break;
    }
    return listings;
  }
  function parseShop(doc) {
    let org = null;
    for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
      try {
        const data = JSON.parse(script.textContent || "null");
        const entries = Array.isArray(data) ? data : [data];
        org = entries.find((x) => x && (x["@type"] === "Organization" || Array.isArray(x["@type"]) && x["@type"].includes("Organization")));
        if (org) break;
      } catch (_) { /* Bozuk JSON-LD atlanır. */ }
    }
    const body = doc.body ? doc.body.innerText || doc.body.textContent || "" : "";
    let sales = null;
    for (const el of Array.from(doc.querySelectorAll("a,span,div"))) {
      const match = text(el).match(/^([\d.,]+)\s+Sales?$/i);
      if (match) { sales = parseCount(match[1]); break; }
    }
    if (sales === null) {
      const match = body.match(/([\d.,]+\s*[km]?)\s*\n?\s*sales\b/i);
      if (match) sales = parseCount(match[1]);
    }
    const opened = body.match(/On Etsy since\s*(\d{4})/i);
    const years = body.match(/(\d+)\s*years?\s*\n?\s*on Etsy/i);
    const location = org && typeof org.location === "string" ? org.location : org && org.address ? (typeof org.address === "string" ? org.address : [org.address.addressLocality, org.address.addressRegion, org.address.addressCountry].filter(Boolean).join(", ")) : null;
    const reviewCount = org && org.aggregateRating ? parseCount(org.aggregateRating.reviewCount) : null;
    const rating = org && org.aggregateRating ? parseMoney(org.aggregateRating.ratingValue) : null;
    if (sales === null) return { missing: true };
    return { totalSales: sales, rating, reviewCount, location: location || null, openedYear: opened ? Number(opened[1]) : years ? new Date().getFullYear() - Number(years[1]) : null };
  }
  function isBlocked(doc) {
    const body = doc.body ? (doc.body.innerText || doc.body.textContent || "") : "";
    return !!doc.querySelector('iframe[src*="captcha-delivery"]') || /unusual activity|verify you are human/i.test(body) || (/etsy\.com/i.test(doc.title || "") && !doc.querySelector(".v2-listing-card"));
  }
  globalThis.LeanEtsyParse = { parseSearch, parseShop, isBlocked, parseMoney, parseCount };
})();
