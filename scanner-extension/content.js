(() => {
  try { if (window.__otoAramaAlive && window.__otoAramaAlive()) return; } catch (e) {}
  window.__otoAramaAlive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
  const L = window.__lean;           // lean-shared.js: bekçi sinyali, bekleme, doğrulama nöbeti, ayar birleştirme
  if (!L) return;

  const SEARCH_BOX = "#twotabsearchtextbox";
  const SUBMIT_BTN = "#nav-search-submit-button";
  const RESULT_ITEM = 'div[data-component-type="s-search-result"][data-asin]';
  const NEXT_BTN = "a.s-pagination-next:not(.s-pagination-disabled)";
  const SETTING_KEYS = ["roundMin", "roundMax", "goMin", "goMax", "scrollMin", "scrollMax", "nextMin", "nextMax",
    "betweenMin", "betweenMax", "restMin", "restMax", "emptyMin", "emptyMax", "maxPages"];
  const DEFAULTS = { roundMin: 1, roundMax: 4, goMin: 3, goMax: 10, scrollMin: 4, scrollMax: 12, nextMin: 1, nextMax: 5,
    betweenMin: 10, betweenMax: 30, restMin: 5, restMax: 10, emptyMin: 3, emptyMax: 6, maxPages: 20 };
  let busy = false;

  const { sleep, get, set, bg, beat } = L;
  const scrollBehavior = () => (document.hidden ? "auto" : "smooth"); // gizliyken animasyon çalışmaz
  const rand = (min, max) => min + Math.random() * (max - min);
  const randInt = (min, max) => Math.floor(rand(Math.round(min), Math.round(max) + 1));
  const sec = (ms) => (ms / 1000).toFixed(1);
  const fmtClock = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

  function log(msg) {
    try { beat(); } catch (e) {}
    console.log("[Oto Arama] " + msg);
    set({ lastLog: new Date().toLocaleTimeString() + " — " + msg }).catch(() => {});
  }

  function badge(text, autoHideMs, quiet) {
    let el = document.getElementById("oto-arama-badge");
    if (!text) { if (el) el.remove(); return; }
    if (!quiet) log(text);
    if (L.verifyBannerUp()) return;   // doğrulama uyarısı açıkken ikinci kutu gösterme
    if (!el) {
      el = document.createElement("div");
      el.id = "oto-arama-badge";
      el.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;background:#232f3e;color:#fff;padding:10px 14px;border-radius:6px;font:13px/1.4 sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3);max-width:320px";
      document.body.appendChild(el);
    }
    el.textContent = text;
    if (autoHideMs) setTimeout(() => badge(""), autoHideMs);
  }

  // Hedef çıkana kadar bekler. Amazon doğrulama sayfası görünürse hemen null döner
  // (hedef öğe olmadığı için asla ona bir işlem yapılmaz).
  function waitFor(selector, timeout = 15000) {
    return new Promise((resolve) => {
      const found = document.querySelector(selector);
      if (found) return resolve(found);
      if (L.detectVerification()) return resolve(null);
      const obs = new MutationObserver(() => {
        const el = document.querySelector(selector);
        if (el) { obs.disconnect(); resolve(el); }
        else if (L.detectVerification()) { obs.disconnect(); resolve(null); }
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
      sleep(timeout).then(() => { obs.disconnect(); resolve(document.querySelector(selector)); });
    });
  }

  // Çalışma açık ve Amazon doğrulaması beklemiyorsa true (bekçiye de "yaşıyorum" der)
  const stillRunning = async () => {
    const s = await get(["running", "verifyHold"]);
    const r = !!s.running && !s.verifyHold;
    if (r) beat();
    return r;
  };

  async function waitMs(ms, labelFn) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (!(await stillRunning())) return false;
      if (labelFn) badge(labelFn(end - Date.now()), 0, true);
      await sleep(Math.min(1000, end - Date.now()));
    }
    return stillRunning();
  }

  async function typeLikeHuman(input, text) {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(rand(200, 600));
    for (const ch of text) {
      setter.call(input, input.value + ch);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(ch === " " ? rand(120, 380) : rand(60, 240));
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function scrollLikeHuman(totalMs) {
    const steps = randInt(6, 14);
    const weights = Array.from({ length: steps }, () => rand(0.5, 1.5));
    const sum = weights.reduce((a, b) => a + b, 0);
    let progress = 0;
    for (let i = 0; i < steps; i++) {
      if (!(await stillRunning())) return false;
      progress = i === steps - 1 ? 1 : Math.min(1, progress + rand(0.6, 1.4) / steps);
      let target = document.body.scrollHeight * progress;
      if (i < steps - 1 && Math.random() < 0.15) target -= rand(100, 400);
      window.scrollTo({ top: Math.max(0, target), behavior: scrollBehavior() });
      await sleep((totalMs * weights[i]) / sum);
    }
    window.scrollTo({ top: document.body.scrollHeight, behavior: scrollBehavior() });
    await sleep(rand(300, 900));
    return true;
  }

  const isNoResultsPage = () =>
    /no results for|did not match any products|keine ergebnisse|aucun résultat|nessun risultato|no hay resultados|sonuç bulunamadı/i
      .test((document.querySelector(".s-no-results-filler, [data-component-type='s-result-info-bar'], #search, .s-main-slot") || document.body || {}).textContent || "");

  // ================= ÜRÜN KARTINDAN VERİ ÇIKARMA =================
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const txt = (root, sel) => { const e = root.querySelector(sel); return e ? clean(e.textContent) : ""; };
  const primeFilterOn = () => /p_85(%3A|:)/i.test(location.search);
  const PRIME_ICON = "i.a-icon-prime, span.a-icon-prime, i[class*='a-icon-prime'], .s-prime, " +
    "[aria-label='Amazon Prime'], [aria-label*='Prime' i] i.a-icon, img[alt*='Prime' i]";
  const AMAZON_OWN_BRANDS = /^(amazon basics|amazonbasics|amazon essentials|amazon aware|amazon collection|solimo|presto!|happy belly|wag|mama bear|goodthreads|daily ritual|core 10|stone & beam|rivet|pinzon|find\.|206 collective|denali|eono|umi|amazon commercial|amazon brand|amazon)\b/i;

  // "$1,299.99" / "19,99 €" / "¥1,980" -> sayı
  function parseNum(t) {
    if (!t) return null;
    let m = String(t).replace(/[^\d.,]/g, "");
    if (!m) return null;
    const lastDot = m.lastIndexOf("."), lastComma = m.lastIndexOf(",");
    if (lastComma > lastDot && m.length - lastComma - 1 <= 2) m = m.replace(/\./g, "").replace(",", ".");
    else if (lastComma > lastDot) m = m.replace(/,/g, "");           // 1,980
    else m = m.replace(/,/g, "");
    const n = parseFloat(m);
    return isFinite(n) ? n : null;
  }
  // "1K+" / "12,345" / "2.3M" -> tam sayı
  function parseCount(t) {
    if (!t) return null;
    const m = String(t).replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([KkMm])?/);
    if (!m) return null;
    let n = parseFloat(m[1]);
    if (m[2]) n *= /k/i.test(m[2]) ? 1000 : 1000000;
    return Math.round(n);
  }
  const currencyOf = (t) => { const m = (t || "").match(/[$€£¥₺]|TL|CA\$|A\$|EUR|USD|GBP|JPY/); return m ? m[0] : ""; };

  // Marka olamayacak metinler: sertifika/rozet, kargo, fiyat, reklam vb.
  const NOT_BRAND = /(certified|certification|verified|standard|climate|pledge|recycl|organic|compostable|carbon|sustainab|fair\s*trade|oeko|\bfsc\b|cradle to cradle|biodegradable|energy star|bluesign|rainforest alliance|textile|small business|best ?seller|amazon'?s choice|overall pick|sponsored|delivery|shipping|ships|\bprime\b|coupon|\bdeal\b|bought|out of 5|stars?\b|ratings?\b|reviews?\b|limited time|new release|[$€£¥]|\d+%)/i;
  function plausibleBrand(b, title) {
    b = clean(b).replace(/^(by|brand:?|marke:?|marka:?)\s+/i, "");
    if (!b || b.length > 40 || b.split(" ").length > 5) return "";
    if (NOT_BRAND.test(b)) return "";
    if (/^(visit|see|shop|more|options?|generic)$/i.test(b)) return "";
    if (title) {
      const t = title.toLowerCase(), x = b.toLowerCase();
      if (x === t) return "";
      if (t.startsWith(x) && x.length > t.length * 0.5) return "";   // başlığın büyük kısmı kopyalanmış
      if (x.length > 15 && !t.includes(x) && x.split(" ").length > 3) return ""; // uzun ve başlıkla ilgisiz cümle
    }
    return b;
  }

  function cardTitleAndBrand(el) {
    const h2s = [...el.querySelectorAll("h2")];
    // Başlık: aria-label'lı h2, yoksa en uzun h2
    const titleEl = h2s.find(h => h.getAttribute("aria-label")) ||
      h2s.slice().sort((a, b) => clean(b.textContent).length - clean(a.textContent).length)[0];
    const title = clean(titleEl && (titleEl.getAttribute("aria-label") || titleEl.textContent))
      .replace(/^(sponsored ad|sponsored|gesponserte anzeige|annonce sponsorisée)\s*[-–:]\s*/i, "");
    const titleLower = title.toLowerCase();

    const candidates = [];
    // 1) Başlığın üstündeki kısa h2 (yalnızca başlıkla aynı/kopya değilse)
    for (const h of h2s) {
      if (h === titleEl) continue;
      const t = clean(h.getAttribute("aria-label") || h.textContent);
      if (t && !titleLower.startsWith(t.toLowerCase().slice(0, 30)) || (t && t.length <= 40)) candidates.push(t);
    }
    // 2) Başlık bloğundaki marka satırı
    el.querySelectorAll("[data-cy='title-recipe'] .s-line-clamp-1 span, .s-title-instructions-style .a-size-base-plus.a-color-base, " +
      "[data-cy='title-recipe'] .a-row .a-size-base-plus.a-color-base, h5 .a-size-base-plus")
      .forEach(e => { if (!e.closest("h2") || e.closest("h2") !== titleEl) candidates.push(clean(e.textContent)); });
    // 3) "by Marka" satırı
    for (const row of el.querySelectorAll(".a-row.a-size-base.a-color-secondary, .a-row.a-color-secondary")) {
      const m = clean(row.textContent).match(/^(?:by|von|de|par|di|da)\s+(.{1,60}?)(?:\s*\||$)/i);
      if (m) candidates.push(m[1]);
    }
    let brand = "";
    for (const c of candidates) { brand = plausibleBrand(c, title); if (brand) break; }
    return { title, brand };
  }

  // Prime tespiti: birden fazla işarete bakar, hangilerinin bulunduğunu da kaydeder
  function primeSignals(el, all, sponsored) {
    const sig = [];
    if (el.querySelector(PRIME_ICON)) sig.push("icon");
    const delivery = clean((el.querySelector("[data-cy='delivery-recipe'], .s-align-children-center, .udm-primary-delivery-message") || {}).textContent);
    if (/\bprime\b/i.test(delivery)) sig.push("delivery_text");
    if (/(free|kostenlose|gratuite|gratis)\s+.{0,40}prime|prime\s+(members|mitglieder|membres)|with prime/i.test(all)) sig.push("prime_text");
    if (/try before you buy/i.test(all) && /prime/i.test(all)) sig.push("prime_try");
    if (/(shipped|ships|fulfilled) by amazon|versand durch amazon|expédié par amazon|spedito da amazon|enviado por amazon/i.test(all)) sig.push("ships_from_amazon_text");
    if (primeFilterOn() && !sponsored) sig.push("prime_filter");
    return sig;
  }

  function extractCard(el, pageNo, position) {
    const asin = (el.getAttribute("data-asin") || "").trim();
    const all = clean(el.textContent);
    const sponsored = !!el.querySelector(".puis-sponsored-label-text, .s-sponsored-label-text, [aria-label*='Sponsored'], [aria-label*='Gesponsert']") ||
      el.classList.contains("AdHolder") || /^(sponsored|gesponsert|sponsorisé|sponsorizzato|patrocinado)\b/i.test(all);
    const { title, brand } = cardTitleAndBrand(el);

    // Fiyat
    const priceText = txt(el, ".a-price:not(.a-text-price) .a-offscreen") || txt(el, ".a-price .a-offscreen");
    const listPriceText = txt(el, ".a-price.a-text-price .a-offscreen");
    const price = parseNum(priceText), listPrice = parseNum(listPriceText);
    const pricePer = (all.match(/\(([^()]{1,25}\/\s?[A-Za-z .]{1,20})\)/) || [])[1] || "";
    const otherOffers = (all.match(/(?:more buying choices|weitere angebote)[^$€£¥]{0,60}([$€£¥][\d.,]+|[\d.,]+\s?€)/i) || [])[1] || "";

    // Puan ve yorum
    const ratingText = txt(el, "i[class*='a-icon-star'] .a-icon-alt, span[class*='a-icon-star'] .a-icon-alt, [aria-label*='out of 5' i], [aria-label*='von 5' i]") ||
      ((el.querySelector("[aria-label*='out of 5' i]") || {}).getAttribute?.("aria-label") || "");
    const rating = parseNum((ratingText.match(/^\s*(\d+[.,]\d|\d)/) || [])[1]);
    const reviewEl = el.querySelector("a[href*='customerReviews'] span, a[href*='#customerReviews'] span, [aria-label$='ratings' i], [aria-label$='rating' i], span.s-underline-text");
    const reviewCount = reviewEl ? parseCount(reviewEl.getAttribute("aria-label") || reviewEl.textContent) : null;

    // Satış sinyalleri
    const boughtText = (all.match(/(\d[\d.,]*\s*[KkMm]?\+?)\s*(?:bought in past month|mal im letzten monat gekauft|achetés le mois dernier)/i) || [])[0] || "";
    const bought = boughtText ? parseCount(boughtText) : null;

    // Rozetler
    const badges = new Set();
    el.querySelectorAll(".a-badge-text, .a-badge-label-inner, [data-a-badge-type], [id*='best-seller'] , .s-label-popover-default, .a-badge-supplementary-text")
      .forEach(b => { const t = clean(b.textContent); if (t && t.length < 60) badges.add(t); });
    const flags = {
      best_seller: /best seller|bestseller|meistverkauft/i.test(all),
      amazons_choice: /amazon'?s choice/i.test(all),
      overall_pick: /overall pick/i.test(all),
      limited_deal: /limited time deal|deal of the day|lightning deal|blitzangebot/i.test(all),
      climate_pledge: /climate pledge friendly/i.test(all),
      small_business: /small business/i.test(all),
      new_release: /new release|neuerscheinung/i.test(all)
    };
    const coupon = (all.match(/(save\s+[$€£]?\d[\d.,]*%?\s*(?:with coupon|on \d+ select item)|\d+%\s*(?:coupon|off coupon)|spare\s+\d+%?.{0,20}coupon)/i) || [])[0] || "";
    const stock = (all.match(/only \d+ left in stock[^.]*|nur noch \d+ (?:auf lager|vorrätig)/i) || [])[0] || "";
    const deliveryText = clean((el.querySelector("[data-cy='delivery-recipe'], .udm-primary-delivery-message") || {}).textContent);
    const freeDelivery = /free delivery|free shipping|kostenlose lieferung|livraison gratuite/i.test(all);
    const variations = (all.match(/\+\s?\d+\s*(?:other\s+)?(?:colors?|sizes?|styles?|patterns?|options?|farben|größen)(?:\/\w+)?/i) || [])[0] || "";

    // Görsel ve link
    const img = el.querySelector("img.s-image");
    const linkEl = el.querySelector("h2 a, a.a-link-normal.s-no-outline, a[href*='/dp/']");

    const signals = primeSignals(el, all, sponsored);

    return {
      asin,
      title,
      brand,
      amazon_brand: !!(brand && AMAZON_OWN_BRANDS.test(brand)),
      prime: signals.length > 0,
      prime_signals: signals,
      price,
      price_text: priceText,
      list_price: listPrice,
      currency: currencyOf(priceText || listPriceText),
      discount_pct: price && listPrice && listPrice > price ? Math.round((1 - price / listPrice) * 100) : null,
      price_per_unit: pricePer,
      other_offers_from: otherOffers,
      rating,
      review_count: reviewCount,
      bought_past_month: bought,
      bought_past_month_text: boughtText,
      badges: [...badges],
      ...flags,
      coupon,
      stock_text: stock,
      free_delivery: freeDelivery,
      delivery_text: deliveryText,
      variations_text: variations,
      image: img ? img.getAttribute("src") || "" : "",
      image_large: img && img.getAttribute("srcset") ? img.getAttribute("srcset").split(",").pop().trim().split(" ")[0] : "",
      url: `${location.origin}/dp/${asin}`,
      search_url_path: linkEl ? (linkEl.getAttribute("href") || "").split("?")[0] : "",
      page: pageNo,
      position,
      sponsored,
      scanned_at: new Date().toISOString()
    };
  }

  function collectFromPage(pageNo, primeOnly) {
    const items = [];
    let position = 0, seen = 0, skipped = 0;
    document.querySelectorAll(RESULT_ITEM).forEach((el) => {
      const asin = (el.getAttribute("data-asin") || "").trim();
      if (!/^[A-Z0-9]{10}$/.test(asin)) return;
      position++; seen++;
      let item;
      try { item = extractCard(el, pageNo, position); }
      catch (e) { item = { asin, url: `${location.origin}/dp/${asin}`, page: pageNo, position, prime: false, prime_signals: [], error: e.message }; }
      if (primeOnly && !item.prime) { skipped++; return; }
      items.push(item);
    });
    return { items, seen, skipped };
  }

  // Sol menüdeki "Brands / Marke / Marka" filtre listesindeki tüm markalar (gizli "daha fazla" kısmı dahil)
  const BRAND_HEADING = /^(brands?|brand name|marke|marken|marque|marques|marca|marcas|marchio|marchi|marka|markalar|ブランド)$/i;
  function sidebarBrands() {
    const root = document.querySelector("#s-refinements") || document;
    const lists = new Set();
    const legacy = document.querySelector("#brandsRefinements ul");
    if (legacy) lists.add(legacy);
    root.querySelectorAll("[id$='-title'], span.a-text-bold, h2, legend").forEach((h) => {
      if (!BRAND_HEADING.test(clean(h.textContent))) return;
      const byId = h.id && document.querySelector(`ul[aria-labelledby="${h.id}"]`);
      if (byId) { lists.add(byId); return; }
      let n = h;
      for (let i = 0; i < 4 && n; i++, n = n.parentElement) {
        let sib = n.nextElementSibling;
        while (sib && !sib.matches("ul") && !sib.querySelector("ul")) sib = sib.nextElementSibling;
        if (sib) { lists.add(sib.matches("ul") ? sib : sib.querySelector("ul")); return; }
      }
    });
    const out = new Set();
    lists.forEach((ul) => ul.querySelectorAll("li").forEach((li) => {
      const span = li.querySelector("span.a-size-base.a-color-base, span.a-size-base, a span");
      let t = clean(span ? span.textContent : li.textContent).replace(/\s*\(\d[\d.,]*\)\s*$/, "");
      if (t && t.length <= 60 && !/^(see (more|less|all)|mehr|weniger|voir plus|any brand|alle)$/i.test(t)) out.add(t);
    }));
    return [...out];
  }

  // Başlıkta geçen markayı listeden bul (en uzun eşleşme; başta geçen tercih edilir)
  function brandFromTitle(title, brands) {
    if (!title || !brands.length) return "";
    const T = " " + title.toLowerCase().replace(/[^\p{L}\p{N}&'+]+/gu, " ") + " ";
    let best = "", bestScore = -1;
    for (const b of brands) {
      if (/^generic$/i.test(b) || !plausibleBrand(b)) continue;
      const B = b.toLowerCase().replace(/[^\p{L}\p{N}&'+]+/gu, " ").trim();
      if (B.length < 2) continue;
      const idx = T.indexOf(" " + B + " ");
      if (idx < 0) continue;
      const score = B.length + (idx === 0 ? 100 : 0);
      if (score > bestScore) { best = b; bestScore = score; }
    }
    return best;
  }

  // Sayfa bilgisi: toplam sonuç yazısı
  function pageInfo() {
    const t = txt(document, "[data-component-type='s-result-info-bar'] h1 span, .s-desktop-toolbar h1 span, #search .s-breadcrumb span");
    const total = (t.match(/(?:of|von|sur|di|de)\s+(?:over\s+|über\s+|plus de\s+)?([\d.,]+)/i) || [])[1];
    return { result_count_text: t, result_count: total ? parseCount(total) : null, search_url: location.href };
  }

  // Sol menüdeki Prime filtresinin linkini bul
  function findPrimeFilterLink() {
    const cands = document.querySelectorAll(
      "#primeRefinements a, li[id^='p_85/'] a, #s-refinements a[href*='p_85%3A'], #s-refinements a[href*='p_85:']");
    for (const a of cands) if (a.href && /p_85/i.test(a.href)) return a;
    return null;
  }

  async function saveItems(keyword, newItems) {
    const { results = {} } = await get("results");
    const list = results[keyword] || [];
    const seen = new Set(list.map(i => i.asin));
    let added = 0;
    for (const it of newItems) if (!seen.has(it.asin)) { seen.add(it.asin); list.push(it); added++; }
    results[keyword] = list;
    await set({ results });
    return { added, total: list.length };
  }

  async function loadState() {
    const raw = await get(["mode", "running", "phase", "round", "page", "resumeAt", "serverUrl", "primeOnly", "primeTried",
      ...L.SETTING_META_KEYS, ...SETTING_KEYS]);
    // sunucu temposu varsayılanın yerine geçer, kullanıcının elle değiştirdiği ise ikisinin üstündedir
    const s = L.effective(raw, SETTING_KEYS, DEFAULTS);
    return Object.assign(s, {
      running: !!raw.running,
      mode: raw.mode || "collector",
      phase: raw.phase || "fetch",
      round: raw.round || [],
      page: raw.page || 1,
      resumeAt: raw.resumeAt || null,
      primeOnly: raw.primeOnly !== false,
      primeTried: !!raw.primeTried,
      serverMode: !!(raw.serverUrl || "").trim()
    });
  }

  async function scheduleWait(phase, ms, msg) {
    await set({ phase, resumeAt: Date.now() + ms });
    if (msg) log(msg);
    return "next";
  }

  // Gönderilemeyen sonuçları tekrar dene
  async function flushOutbox() {
    const { outbox = [], stats = {} } = await get(["outbox", "stats"]);
    if (!outbox.length) return;
    const left = [];
    for (const item of outbox) {
      const r = await bg({ type: "SEND_RESULTS", id: item.id, payload: item.payload });
      if (r.ok) {
        stats.sentKeywords = (stats.sentKeywords || 0) + 1;
        stats.sentAsins = (stats.sentAsins || 0) + item.payload.asins.length;
        log(`Bekleyen "${item.payload.keyword}" sonuçları gönderildi.`);
      } else left.push(item);
    }
    await set({ outbox: left, stats });
  }

  // TUR BAŞLANGICI: rastgele 1–4 kelime al
  async function startRound(s) {
    const n = randInt(s.roundMin, s.roundMax);
    let round = [];

    if (s.serverMode) {
      await flushOutbox();
      badge(`Yeni tur: sunucudan ${n} kelime isteniyor…`);
      const r = await bg({ type: "FETCH_KEYWORDS", count: n });
      const retry = rand(s.emptyMin, s.emptyMax) * 60000;
      if (!r.ok && (r.status === 401 || r.status === 403)) {
        await set({ running: false });
        badge("Sunucu reddetti: " + r.error);
        return "stop";
      }
      if (!r.ok) return scheduleWait("empty", retry, `Sunucudan kelime alınamadı: ${r.error}. ${fmtClock(retry)} dk sonra tekrar denenecek.`);
      // Sunucu eklentiyi dinlendiriyor / CAPTCHA'da: döngü başındaki durum beklemesi mesajı gösterir
      if (r.data && r.data.status && r.data.status !== "active") return "next";
      round = ((r.data && r.data.keywords) || [])
        .filter(k => k && k.id != null && String(k.keyword || "").trim())
        .map(k => ({ id: String(k.id), keyword: String(k.keyword).trim(), source: "server" }));
      if (!round.length) return scheduleWait("empty", retry, `Sunucuda taranacak kelime yok. ${fmtClock(retry)} dk sonra tekrar sorulacak.`);
    } else {
      const { ideas = [] } = await get("ideas");
      if (!ideas.length) {
        await set({ running: false, phase: "fetch", round: [] });
        badge("Yerel liste bitti, taranacak kelime kalmadı.", 15000);
        return "stop";
      }
      round = ideas.slice(0, n).map(k => ({ id: null, keyword: k, source: "local" }));
      await set({ ideas: ideas.slice(n) }); // taranacaklar listeden silinir
    }

    await set({ round, phase: "search", page: 1, resumeAt: null });
    log(`Yeni tur (${round.length} kelime): ${round.map(r => r.keyword).join(", ")}`);
    return "next";
  }

  async function doSearch(s) {
    const cur = s.round[0];
    if (!cur) { await set({ phase: "fetch" }); return "next"; }

    // Eklentinin sitesi (US → amazon.com, UK → amazon.co.uk) farklıysa önce oraya git
    const off = await L.offDomain();
    if (off) {
      badge(`Bu eklenti ${off.replace("https://", "")} üzerinde çalışır, oraya gidiliyor…`);
      await sleep(rand(800, 1800));
      location.href = off + "/";
      return "stop";
    }
    const box = await waitFor(SEARCH_BOX);
    if (!box) {
      if (await L.gate()) return "stop"; // kutu yok çünkü doğrulama sayfası olabilir
      badge("Arama kutusu bulunamadı.");
      return "stop";
    }

    badge(`Yazılıyor: "${cur.keyword}" (turda ${s.round.length} kelime kaldı)`);
    await typeLikeHuman(box, cur.keyword);

    const wait = rand(s.goMin, s.goMax) * 1000;
    const ok = await waitMs(wait, (l) => `Yazıldı: "${cur.keyword}" — Go'ya ${sec(l)} sn`);
    if (!ok) { badge("Durduruldu.", 3000); return "stop"; }

    const btn = document.querySelector(SUBMIT_BTN);
    if (!btn) { badge("Go butonu bulunamadı."); return "stop"; }
    await set({ phase: "collect", page: 1, primeTried: false });
    btn.click();
    return "stop"; // sayfa değişiyor, yeni sayfada devam
  }

  async function doCollect(s) {
    const cur = s.round[0];
    if (!cur) { await set({ phase: "fetch" }); return "next"; }

    const onResults = /\/s[?/]/.test(location.pathname + location.search) || document.querySelector(RESULT_ITEM);
    if (!onResults) { await set({ phase: "search", page: 1 }); return "next"; }

    const first = await waitFor(RESULT_ITEM, 20000);
    if (!first && (await L.gate())) return "stop";   // CAPTCHA / devam et sayfası: DOKUNMA, insan geçecek
    if (!first && !isNoResultsPage()) {
      const { pageRetry = 0 } = await get("pageRetry");
      if (pageRetry < 1) {
        await set({ pageRetry: pageRetry + 1 });
        log(`"${cur.keyword}" sayfa ${s.page}: ürünler yüklenmedi, sayfa bir kez yenileniyor.`);
        await sleep(rand(1500, 3500));
        location.reload();
        return "stop";
      }
      log(`"${cur.keyword}" sayfa ${s.page}: yenilemeden sonra da ürün gelmedi.`);
    }
    await set({ pageRetry: 0 });
    if (!first) {
      badge(`"${cur.keyword}" için sonuç bulunamadı.`);
      return finishKeyword(s, "no_results", 0);
    }

    // İlk sayfada sol menüden Prime filtresini aç (bir insan gibi tıklayarak)
    if (s.primeOnly && s.page === 1 && !primeFilterOn() && !s.primeTried) {
      await set({ primeTried: true });
      const link = findPrimeFilterLink();
      if (link) {
        const ok = await waitMs(rand(s.nextMin, s.nextMax) * 1000, (l) => `"${cur.keyword}" — Prime filtresi ${sec(l)} sn sonra açılacak`);
        if (!ok) { badge("Durduruldu.", 3000); return "stop"; }
        link.scrollIntoView({ block: "center", behavior: scrollBehavior() });
        await sleep(rand(300, 900));
        location.href = link.href;
        return "stop";
      }
      if (location.hostname === "www.amazon.com") {
        const u = new URL(location.href);
        const rh = u.searchParams.get("rh");
        u.searchParams.set("rh", rh ? rh + ",p_85:2470955011" : "p_85:2470955011");
        log(`"${cur.keyword}": Prime filtresi menüde görünmedi, adres üzerinden açılıyor.`);
        await sleep(rand(800, 2000));
        location.href = u.toString();
        return "stop";
      }
      log(`"${cur.keyword}": Prime filtresi bulunamadı, ürünler Prime işaretlerine göre ayıklanacak.`);
    }

    await sleep(rand(500, 2000));
    const scrollMs = rand(s.scrollMin, s.scrollMax) * 1000;
    badge(`"${cur.keyword}" — sayfa ${s.page} / ${s.maxPages} kaydırılıyor (${sec(scrollMs)} sn)`);
    if (!(await scrollLikeHuman(scrollMs))) { badge("Durduruldu.", 3000); return "stop"; }

    const { items, seen, skipped } = collectFromPage(s.page, s.primeOnly);
    {
      const { kwMeta = {} } = await get("kwMeta");
      const prev = kwMeta[cur.keyword] || {};
      const base = s.page === 1 ? { ...pageInfo(), prime_filter_applied: primeFilterOn() } : prev;
      const brands = [...new Set([...(prev.brands_sidebar || []), ...sidebarBrands()])];
      kwMeta[cur.keyword] = { ...base, brands_sidebar: brands };
      await set({ kwMeta });
    }
    const { added, total } = await saveItems(cur.keyword, items);
    log(`"${cur.keyword}" sayfa ${s.page}: ${seen} ürün, ${items.length} Prime` +
      (skipped ? ` (${skipped} Prime olmayan atlandı)` : "") + ` — +${added} yeni, toplam ${total}`);
    if (s.primeOnly && seen > 0 && items.length === 0 && s.page === 1 && !primeFilterOn()) {
      log("UYARI: Bu sayfada hiç Prime rozeti görünmüyor. Amazon'da teslimat adresinin ABD (ör. posta kodu 10001) olduğundan emin ol.");
    }

    const next = document.querySelector(NEXT_BTN);
    if (s.page < s.maxPages && next) {
      const ok = await waitMs(rand(s.nextMin, s.nextMax) * 1000,
        (l) => `"${cur.keyword}" sayfa ${s.page}: toplam ${total} ASIN — sonraki sayfaya ${sec(l)} sn`);
      if (!ok) { badge("Durduruldu.", 3000); return "stop"; }
      await set({ page: s.page + 1 });
      if (next.href) location.href = next.href; else next.click();
      return "stop";
    }
    return finishKeyword(s, "done", s.page);
  }

  // KELİME BİTTİ: sunucuya gönder, yerelden sil, sıradakine geç
  async function finishKeyword(s, status, pagesScanned) {
    const cur = s.round[0];
    const { results = {}, stats = {}, outbox = [], ideas = [], kwMeta = {} } = await get(["results", "stats", "outbox", "ideas", "kwMeta"]);
    const asins = results[cur.keyword] || [];
    const meta = kwMeta[cur.keyword] || {};
    const brandList = meta.brands_sidebar || [];
    let matched = 0;
    for (const it of asins) {
      if (it.brand) { it.brand_source = it.brand_source || "card"; continue; }
      const b = brandFromTitle(it.title, brandList);
      if (b) { it.brand = b; it.brand_source = "title_match"; matched++; }
      else { it.brand = null; it.brand_source = null; }
    }
    if (asins.length) log(`"${cur.keyword}": marka — kartta ${asins.filter(a => a.brand_source === "card").length}, ` +
      `menüdeki ${brandList.length} markadan başlıkla eşleşen ${matched}, boş ${asins.filter(a => !a.brand).length}`);

    if (cur.source === "server") {
      const payload = {
        keyword: cur.keyword,
        status,
        pages_scanned: pagesScanned,
        marketplace: location.host,
        prime_only: s.primeOnly,
        prime_filter_applied: !!meta.prime_filter_applied,
        result_count: meta.result_count ?? null,
        result_count_text: meta.result_count_text || "",
        brands_sidebar: brandList,
        search_url: meta.search_url || "",
        asin_count: asins.length,
        scanned_at: new Date().toISOString(),
        client_version: chrome.runtime.getManifest().version,
        asins
      };
      badge(`"${cur.keyword}" — ${asins.length} ASIN sunucuya gönderiliyor…`);
      const r = await bg({ type: "SEND_RESULTS", id: cur.id, payload });
      if (r.ok) {
        stats.sentKeywords = (stats.sentKeywords || 0) + 1;
        stats.sentAsins = (stats.sentAsins || 0) + asins.length;
        log(`"${cur.keyword}" gönderildi (${asins.length} ASIN) ve yerelden silindi.`);
      } else {
        outbox.push({ id: cur.id, payload });
        log(`"${cur.keyword}" gönderilemedi (${r.error}). Bekleyenlere eklendi, sonra tekrar denenecek.`);
      }
      delete results[cur.keyword];
      delete kwMeta[cur.keyword];
    }

    const round = s.round.slice(1);
    await set({ results, stats, outbox, kwMeta, round, page: 1 });

    if (round.length) {
      const ms = rand(s.betweenMin, s.betweenMax) * 1000;
      return scheduleWait("between", ms, `Sıradaki kelime "${round[0].keyword}", ${sec(ms)} sn sonra.`);
    }
    if (!s.serverMode && !ideas.length) {
      await set({ running: false, phase: "fetch" });
      badge("Yerel liste bitti, tüm kelimeler tarandı.", 15000);
      return "stop";
    }
    const ms = rand(s.restMin, s.restMax) * 60000;
    return scheduleWait("rest", ms, `Tur bitti. ${fmtClock(ms)} dk mola.`);
  }

  async function doWait(s) {
    const labels = { between: "Sıradaki kelimeye", rest: "Tur bitti, mola", empty: "Sunucuya tekrar sorulacak" };
    const left = (s.resumeAt || 0) - Date.now();
    if (left > 0) {
      const extra = s.phase === "between" && s.round[0] ? ` — "${s.round[0].keyword}"` : "";
      const ok = await waitMs(left, (l) => `${labels[s.phase]}: ${fmtClock(l)}${extra}`);
      if (!ok) { badge("Beklerken durduruldu. Başlat'a basınca kalan süreden devam eder.", 5000); return "stop"; }
    }
    const nextPhase = s.phase === "between" && s.round.length ? "search" : "fetch";
    await set({ phase: nextPhase, resumeAt: null });
    return "next";
  }

  async function loop(source) {
    if (busy) return;
    busy = true;
    try {
      for (let steps = 0; steps < 50;) {
        const s = await loadState();
        if (s.mode !== "collector") return; // Veri Gönderici / Stok Kontrol modları product.js'de çalışır
        if (!s.running) { if (source === "start") log("Çalışma durumu kapalı göründü."); return; }
        if (await L.gate()) return;           // Amazon doğrulaması bekliyor: nöbet (lean-shared) devam ettirir
        const pausedMsg = await L.pauseStep(); // sunucu dinlendiriyor / CAPTCHA'da: bekle, sayma
        if (pausedMsg) { badge(pausedMsg, 0, true); continue; }
        steps++;
        let r;
        switch (s.phase) {
          case "fetch": r = await startRound(s); break;
          case "search": r = await doSearch(s); break;
          case "collect": r = await doCollect(s); break;
          case "between": case "rest": case "empty": r = await doWait(s); break;
          default: await set({ phase: "fetch" }); r = "next";
        }
        if (r !== "next") return;
      }
    } catch (e) {
      console.error("[Oto Arama]", e);
      badge("Hata: " + e.message);
    } finally {
      busy = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === "PING") { sendResponse({ ok: true }); return; }
    if (msg && msg.type === "START") { log("Başlat komutu alındı."); loop("start"); sendResponse({ ok: true }); }
  });

  L.onResume(() => loop("resume"));   // doğrulama geçilince taze iş alarak devam
  loop("load");
})();
