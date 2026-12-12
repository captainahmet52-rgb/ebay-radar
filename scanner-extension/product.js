// =====================================================================
//  VERİ GÖNDERİCİ ve STOK KONTROL MODLARI
//  Sunucudan iş partisi alır (veri: ASIN, stok: ürün + ASIN), her ASIN'in ürün
//  sayfasını açar, satın alma kutusu / marka / detay tablosu vb. bilgileri okuyup
//  10'arlı paketler hâlinde sunucuya gönderir. Stok modunda aynı okumadan yalnız
//  buy-box fiyatı / stok durumu sunucuya gider (eBay fiyat-stok güncellemesi).
// =====================================================================
(() => {
  try { if (window.__otoUrunAlive && window.__otoUrunAlive()) return; } catch (e) {}
  window.__otoUrunAlive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
  const L = window.__lean;           // lean-shared.js: bekçi sinyali, bekleme, doğrulama nöbeti, ayar birleştirme
  if (!L || !L.mapProduct) return;

  const P_KEYS = ["pOpenMin", "pOpenMax", "pReadMin", "pReadMax", "pBreakEvery", "pBreakMin", "pBreakMax",
    "pBatchRestMin", "pBatchRestMax", "pBatchSize", "pSendSize"];
  const P_DEFAULTS = {
    pOpenMin: 20, pOpenMax: 40,          // ürünler arası bekleme (sn)
    pReadMin: 4, pReadMax: 10,           // sayfada gezinme/okuma (sn)
    pBreakEvery: 10, pBreakMin: 10, pBreakMax: 30, // her N üründe ek kısa mola (sn)
    pBatchRestMin: 30, pBatchRestMax: 60, // parti bitince mola (sn)
    pBatchSize: 100,                     // tek seferde istenen ASIN
    pSendSize: 10                        // kaç ürün birikince gönderilsin
  };
  const AMAZON_MERCHANT_IDS = new Set(["ATVPDKIKX0DER", "A3P5ROKL5A1OLE", "A3JWKAKR8XB7XF", "A1X6FK5RDHNB96",
    "A11IL2PNWYJU7H", "A1AT7YVPFBWXBL", "A3DWYIK6Y9EEQB", "AN1VRQENFRJN5", "ANEGB3WVEVKZB"]);
  const ASIN_RE = /^[A-Z0-9]{10}$/;
  let busy = false;

  // ---------------- yardımcılar ----------------
  const { sleep, get, set, bg, beat } = L;
  const rand = (min, max) => min + Math.random() * (max - min);
  const sec = (ms) => (ms / 1000).toFixed(0);
  const fmtClock = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  const clean = (t) => (t || "").replace(/[\u200b-\u200f\u202a-\u202e\u00a0\ufeff]/g, " ").replace(/\s+/g, " ").trim();

  function log(msg) {
    try { beat(); } catch (e) {}
    console.log("[Oto Arama • Veri] " + msg);
    set({ lastLog: new Date().toLocaleTimeString() + " — " + msg }).catch(() => {});
  }

  function badge(text, autoHideMs, quiet) {
    let el = document.getElementById("oto-arama-badge");
    if (!text) { if (el) el.remove(); return; }
    if (!quiet) log(text);
    if (!document.body || L.verifyBannerUp()) return;   // doğrulama uyarısı açıkken ikinci kutu gösterme
    if (!el) {
      el = document.createElement("div");
      el.id = "oto-arama-badge";
      el.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;background:#232f3e;color:#fff;padding:10px 14px;border-radius:6px;font:13px/1.4 sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3);max-width:320px";
      document.body.appendChild(el);
    }
    el.textContent = text;
    if (autoHideMs) setTimeout(() => badge(""), autoHideMs);
  }


  // Veri Gönderici / Stok Kontrol açık ve Amazon doğrulaması beklemiyorsa true
  const isProductMode = (m) => m === "product" || m === "stock";
  const stillRunning = async () => {
    const s = await get(["running", "mode", "verifyHold"]);
    const r = !!s.running && isProductMode(s.mode) && !s.verifyHold;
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

  function waitForAny(selectors, timeout = 15000) {
    return new Promise((resolve) => {
      const check = () => { for (const s of selectors) { const e = document.querySelector(s); if (e) return e; } return null; };
      const found = check();
      if (found) return resolve(found);
      if (L.detectVerification()) return resolve(null);   // doğrulama sayfası: bekleme, nöbet devralır
      const obs = new MutationObserver(() => {
        const e = check();
        if (e) { obs.disconnect(); resolve(e); }
        else if (L.detectVerification()) { obs.disconnect(); resolve(null); }
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
      sleep(timeout).then(() => { obs.disconnect(); resolve(check()); });
    });
  }

  // Script/stil içeriğini katmadan metin al
  function textOf(el) {
    if (!el) return "";
    const c = el.cloneNode(true);
    c.querySelectorAll("script, style, noscript").forEach(x => x.remove());
    return clean(c.textContent);
  }
  const textSel = (sels, root = document) => {
    for (const s of [].concat(sels)) {
      for (const e of root.querySelectorAll(s)) { const t = textOf(e); if (t) return t; }
    }
    return "";
  };

  function parseNum(t) {
    if (t == null) return null;
    let m = String(t).replace(/[^\d.,]/g, "");
    if (!m) return null;
    const lastDot = m.lastIndexOf("."), lastComma = m.lastIndexOf(",");
    if (lastComma > lastDot && m.length - lastComma - 1 <= 2) m = m.replace(/\./g, "").replace(",", ".");
    else m = m.replace(/,/g, "");
    const n = parseFloat(m);
    return isFinite(n) ? n : null;
  }
  function parseCount(t) {
    if (!t) return null;
    const m = String(t).replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([KkMm])?/);
    if (!m) return null;
    let n = parseFloat(m[1]);
    if (m[2]) n *= /k/i.test(m[2]) ? 1000 : 1000000;
    return Math.round(n);
  }
  const currencyOf = (t) => { const m = (t || "").match(/CA\$|A\$|[$€£¥₺]|TL|EUR|USD|GBP|JPY/); return m ? m[0] : ""; };

  // ---------------- MARKA ----------------
  const NOT_BRAND = /(certified|certification|verified|standard|climate|pledge|recycl|compostable|carbon|sustainab|fair\s*trade|oeko|\bfsc\b|cradle to cradle|energy star|bluesign|rainforest alliance|small business|best ?seller|amazon'?s choice|sponsored|delivery|shipping|coupon|bought|out of 5|ratings?\b|reviews?\b|[$€£¥]|\d+%)/i;
  function plausibleBrand(b, title) {
    b = clean(b);
    if (!b || b.length > 50 || b.split(" ").length > 6) return "";
    if (NOT_BRAND.test(b)) return "";
    if (/^(visit|see|shop|store|generic|unknown|n\/a|na|none|-)$/i.test(b)) return "";
    if (title) {
      const t = title.toLowerCase(), x = b.toLowerCase();
      if (x === t || (t.startsWith(x) && x.length > t.length * 0.5)) return "";
    }
    return b;
  }
  const BYLINE_PATTERNS = [
    /^visit the (.+?) store$/i,
    /^brand:\s*(.+)$/i,
    /^besuchen sie den (.+?)-store$/i, /^besuche den (.+?)-store$/i, /^marke:\s*(.+)$/i,
    /^visitez la boutique (.+)$/i, /^marque\s*:\s*(.+)$/i,
    /^visita lo store di (.+)$/i, /^visita la tienda de (.+)$/i, /^marca:\s*(.+)$/i,
    /^(.+?)のストアを表示$/, /^ブランド:\s*(.+)$/
  ];

  // ---------------- DETAY TABLOSU ----------------
  // Sayfadaki tüm "etiket: değer" çiftlerini tek sözlükte toplar
  function detailsMap() {
    const map = {};
    const put = (k, v) => {
      k = clean(k).replace(/[\s:‏‎]+$/u, "").replace(/^[\s:]+/, "");
      v = clean(v).replace(/^[:\s]+/, "");
      if (k && v && k.length < 80 && !(k in map)) map[k] = v.slice(0, 1000);
    };
    document.querySelectorAll([
      "#productOverview_feature_div tr", "#poExpander tr",
      "#productDetails_techSpec_section_1 tr", "#productDetails_techSpec_section_2 tr",
      "#productDetails_detailBullets_sections1 tr", "#productDetails_feature_div tr",
      "#prodDetails tr", "#technicalSpecifications_section_1 tr", "#technicalSpecifications_feature_div tr",
      "table.prodDetTable tr", "#tech tr", "#productDetails_expanderTables_depthLeftSections tr",
      "#productDetails_expanderTables_depthRightSections tr"
    ].join(",")).forEach(tr => {
      const th = tr.querySelector("th") || tr.querySelector("td.a-span3") || tr.querySelector("td");
      const tds = [...tr.querySelectorAll("td")];
      const td = tr.querySelector("td.a-span9") || tds[tds.length - 1];
      if (th && td && th !== td) put(textOf(th), textOf(td));
    });
    document.querySelectorAll("#detailBullets_feature_div li, #detailBulletsWrapper_feature_div li, #detailBullets li, #rich_product_information li")
      .forEach(li => {
        const b = li.querySelector("span.a-text-bold");
        if (!b) return;
        const label = textOf(b);
        const full = textOf(li);
        put(label, full.slice(full.indexOf(label) + label.length));
      });
    return map;
  }
  function pick(map, patterns) {
    const keys = Object.keys(map);
    for (const p of patterns) { const k = keys.find(k => p.test(k)); if (k) return map[k]; }
    return "";
  }

  // ---------------- SATIN ALMA KUTUSU ----------------
  function buyboxRoot() {
    return document.querySelector("#qualifiedBuybox, #newAccordionRow_0, #newAccordionRow, #buybox, #desktop_buybox, #rightCol") || document;
  }
  function sellerInfo() {
    const root = buyboxRoot();
    const feat = (name, legacyId) => textSel([
      `[offer-display-feature-name="desktop-${name}"] .offer-display-feature-text-message`,
      `#${legacyId} .offer-display-feature-text-message`,
      `[offer-display-feature-name="desktop-${name}"]`
    ], root) || textSel([`[offer-display-feature-name="desktop-${name}"] .offer-display-feature-text-message`, `#${legacyId} .offer-display-feature-text-message`]);

    let soldBy = feat("merchant-info", "merchantInfoFeature_feature_div");
    let shipsFrom = feat("fulfiller-info", "fulfillerInfoFeature_feature_div");
    let source = soldBy || shipsFrom ? "offer_display" : "";

    // Tablo şeklindeki eski kutu
    if (!soldBy) soldBy = textSel(["[tabular-attribute-name='Sold by'] .tabular-buybox-text-message", ".tabular-buybox-text[tabular-attribute-name='Sold by']"], root);
    if (!shipsFrom) shipsFrom = textSel(["[tabular-attribute-name='Ships from'] .tabular-buybox-text-message", ".tabular-buybox-text[tabular-attribute-name='Ships from']"], root);
    if (!source && (soldBy || shipsFrom)) source = "tabular";

    if (!soldBy) { soldBy = textSel(["#sellerProfileTriggerId"], root); if (soldBy && !source) source = "seller_link"; }

    // Cümle şeklindeki en eski kutu: "Ships from and sold by Amazon.com."
    const sentence = textSel(["#merchant-info", "#merchantInfo", "#buybox-merchant-info"], root);
    if (sentence && (!soldBy || !shipsFrom)) {
      let m;
      if ((m = sentence.match(/ships from and sold by\s+(.+?)\.?\s*$/i))) { soldBy = soldBy || m[1]; shipsFrom = shipsFrom || m[1]; }
      else if ((m = sentence.match(/sold by\s+(.+?)\s+and fulfilled by\s+(amazon[^.]*)/i))) { soldBy = soldBy || m[1]; shipsFrom = shipsFrom || m[2]; }
      else if ((m = sentence.match(/ships from\s+(.+?)\s+and sold by\s+(.+?)\.?\s*$/i))) { shipsFrom = shipsFrom || m[1]; soldBy = soldBy || m[2]; }
      else if ((m = sentence.match(/sold by\s+(.+?)\.?\s*$/i))) { soldBy = soldBy || m[1]; }
      if (!source) source = "merchant_sentence";
    }

    soldBy = clean(soldBy).replace(/\.$/, "").slice(0, 120);
    shipsFrom = clean(shipsFrom).replace(/\.$/, "").slice(0, 120);

    const merchantId = (document.querySelector("#merchantID, input[name='merchantID'], input[name='merchantId']") || {}).value || "";
    const sellerLink = document.querySelector("#sellerProfileTriggerId, #merchantInfoFeature_feature_div a[href*='seller=']");
    const sellerId = sellerLink && sellerLink.href ? ((sellerLink.href.match(/[?&]seller=([A-Z0-9]+)/) || [])[1] || "") : "";
    const isAmazonName = (t) => /^amazon(\.com|\.co\.uk|\.de|\.fr|\.it|\.es|\.ca|\.com\.au|\.co\.jp|\.com\.tr|\.com\.mx|\.nl|\.se|\.pl)?(\s+services)?(\s+llc)?$/i.test(t || "");

    return {
      sold_by: soldBy || null,
      ships_from: shipsFrom || null,
      sold_by_amazon: soldBy ? (isAmazonName(soldBy) || AMAZON_MERCHANT_IDS.has(merchantId)) : (merchantId ? AMAZON_MERCHANT_IDS.has(merchantId) : null),
      ships_from_amazon: shipsFrom ? /^amazon(\.[a-z.]+)?$/i.test(shipsFrom) : null,
      merchant_id: merchantId || null,
      seller_id: sellerId || null,
      seller_info_source: source || null
    };
  }

  function priceInfo() {
    const priceSels = [
      "#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen",
      "#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen",
      "#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen",
      "#corePrice_desktop .a-price:not(.a-text-price) .a-offscreen",
      "#apex_desktop .priceToPay .a-offscreen",
      "#apex_desktop .a-price:not(.a-text-price) .a-offscreen",
      "#tp_price_block_total_price_ww .a-offscreen",
      "#price_inside_buybox", "#newBuyBoxPrice", "#priceblock_ourprice", "#priceblock_dealprice",
      "#priceblock_saleprice", "#kindle-price", "#price"
    ];
    let priceText = "";
    for (const s of priceSels) {
      for (const e of document.querySelectorAll(s)) {
        const t = clean(e.textContent);
        if (t && /\d/.test(t)) { priceText = t; break; }
      }
      if (priceText) break;
    }
    // .a-offscreen boşsa tam/kesirli parçalardan birleştir
    if (!priceText) {
      const box = document.querySelector("#corePriceDisplay_desktop_feature_div .priceToPay, #corePrice_feature_div .a-price, #apex_desktop .priceToPay");
      if (box) {
        const sym = clean((box.querySelector(".a-price-symbol") || {}).textContent);
        const whole = clean((box.querySelector(".a-price-whole") || {}).textContent).replace(/[.,]$/, "");
        const frac = clean((box.querySelector(".a-price-fraction") || {}).textContent);
        if (whole) priceText = `${sym}${whole}${frac ? "." + frac : ""}`;
      }
    }
    const listEl = document.querySelector([
      "#corePriceDisplay_desktop_feature_div .basisPrice .a-offscreen",
      "#corePriceDisplay_desktop_feature_div .a-text-price[data-a-strike] .a-offscreen",
      "#corePrice_desktop .a-text-price[data-a-strike] .a-offscreen",
      "#corePrice_desktop .a-text-price .a-offscreen",
      "#apex_desktop .basisPrice .a-offscreen",
      "#apex_desktop .a-text-price[data-a-strike] .a-offscreen",
      "#listPrice", "#priceblock_listprice"
    ].join(","));
    const listText = listEl ? clean(listEl.textContent) : "";
    const basis = document.querySelector("#corePriceDisplay_desktop_feature_div .basisPrice, #apex_desktop .basisPrice");
    const listLabel = basis ? clean(textOf(basis).replace(listText, "")).replace(/:$/, "") : "";
    const price = parseNum(priceText), listPrice = parseNum(listText);
    const savings = textSel(["#corePriceDisplay_desktop_feature_div .savingsPercentage", "#apex_desktop .savingsPercentage"]);
    return {
      price,
      price_text: priceText || null,
      currency: currencyOf(priceText || listText) || null,
      list_price: listPrice,
      list_price_label: listLabel || null,
      discount_pct: savings ? parseCount(savings) : (price && listPrice && listPrice > price ? Math.round((1 - price / listPrice) * 100) : null)
    };
  }

  // ---------------- GÖRSELLER ve VARYASYONLAR ----------------
  function scriptsContaining(word) {
    return [...document.querySelectorAll("script")].map(s => s.textContent || "").filter(t => t.includes(word));
  }
  function images() {
    const out = [];
    const add = (u) => { if (u && /^https?:\/\//.test(u) && !out.includes(u)) out.push(u); };
    for (const t of scriptsContaining("colorImages")) {
      const start = t.indexOf("colorImages");
      const chunk = t.slice(start, t.indexOf("colorToAsin", start) > 0 ? t.indexOf("colorToAsin", start) : start + 60000);
      const hi = [...chunk.matchAll(/"hiRes"\s*:\s*"(https:[^"]+)"/g)].map(m => m[1]);
      const large = [...chunk.matchAll(/"large"\s*:\s*"(https:[^"]+)"/g)].map(m => m[1]);
      const n = Math.max(hi.length, large.length);
      // hiRes null olabilir; her görsel için büyük olanı tercih et
      const blocks = chunk.split(/\{\s*"hiRes"/).slice(1);
      if (blocks.length) {
        for (const b of blocks) {
          const h = (b.match(/^\s*:\s*"(https:[^"]+)"/) || [])[1];
          const l = (b.match(/"large"\s*:\s*"(https:[^"]+)"/) || [])[1];
          add(h || l);
        }
      } else for (let i = 0; i < n; i++) add(hi[i] || large[i]);
      if (out.length) break;
    }
    if (!out.length) {
      const land = document.querySelector("#landingImage, #imgBlkFront, #ebooksImgBlkFront");
      if (land) {
        add(land.getAttribute("data-old-hires"));
        try {
          const dyn = JSON.parse(land.getAttribute("data-a-dynamic-image") || "{}");
          const best = Object.entries(dyn).sort((a, b) => (b[1][0] * b[1][1]) - (a[1][0] * a[1][1]))[0];
          if (best) add(best[0]);
        } catch (e) {}
        add(land.getAttribute("src"));
      }
      document.querySelectorAll("#altImages img").forEach(img => {
        const src = img.getAttribute("src") || "";
        if (/sprite|play-button|transparent/i.test(src)) return;
        add(src.replace(/\._[^/]*?_\.(jpg|png|webp)$/i, ".$1"));
      });
    }
    return out.slice(0, 30);
  }

  function variationInfo(selfAsin) {
    const found = new Set();
    let parent = "";
    const addAll = (txt, re) => { for (const m of txt.matchAll(re)) if (ASIN_RE.test(m[1])) found.add(m[1]); };
    const scripts = [...document.querySelectorAll("script")].map(s => s.textContent || "");
    for (const t of scripts) {
      if (!parent) parent = (t.match(/"parentAsin"\s*:\s*"([A-Z0-9]{10})"/) || [])[1] || "";
      let i;
      if ((i = t.indexOf("dimensionValuesDisplayData")) >= 0) addAll(t.slice(i, i + 200000).split(/}\s*,\s*"/)[0], /"([A-Z0-9]{10})"\s*:/g);
      if ((i = t.indexOf("asinVariationValues")) >= 0) addAll(t.slice(i, i + 400000), /"([A-Z0-9]{10})"\s*:\s*\{/g);
      if ((i = t.indexOf("dimensionToAsinMap")) >= 0) addAll(t.slice(i, i + 200000).split("}")[0], /"\d+"\s*:\s*"([A-Z0-9]{10})"/g);
      if ((i = t.indexOf("colorToAsin")) >= 0) addAll(t.slice(i, i + 100000).split(/}\s*}/)[0], /"asin"\s*:\s*"([A-Z0-9]{10})"/g);
    }
    document.querySelectorAll("#twister [data-defaultasin], #twister [data-asin], #twister-plus-inline-twister [data-asin], " +
      "[id^='inline-twister-row'] [data-asin], #inline-twister-expander-content [data-asin], [data-csa-c-item-id^='amzn1.asin'] , [data-dp-url*='/dp/']")
      .forEach(e => {
        const v = e.getAttribute("data-defaultasin") || e.getAttribute("data-asin") ||
          ((e.getAttribute("data-csa-c-item-id") || "").match(/([A-Z0-9]{10})$/) || [])[1] ||
          ((e.getAttribute("data-dp-url") || "").match(/\/dp\/([A-Z0-9]{10})/) || [])[1];
        if (v && ASIN_RE.test(v)) found.add(v);
      });
    if (!parent) parent = (document.querySelector("input[name='parentAsin'], #parentAsin") || {}).value || "";
    found.delete(selfAsin);
    if (parent) found.delete(parent);
    const dims = textSel(["#variation_color_name .selection", "#inline-twister-expanded-dimension-text-color_name"]);
    return { variation_asins: [...found].slice(0, 500), parent_asin: parent || null, selected_variation_text: dims || null };
  }

  // ---------------- TÜM ALANLAR ----------------
  function extractProduct(requestedAsin) {
    const title = textSel(["#productTitle", "#title", "#ebooksProductTitle"]);
    const details = detailsMap();
    const finalAsin = (document.querySelector("input#ASIN, input[name='ASIN']") || {}).value ||
      (location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/) || [])[1] || requestedAsin;

    // Marka: byline -> detay tablosu -> boş
    const byEl = document.querySelector("#bylineInfo, #bylineInfo_feature_div a, #brand");
    const bylineText = byEl ? textOf(byEl) : "";
    let brand = "", brandSource = null;
    if (bylineText) {
      for (const re of BYLINE_PATTERNS) {
        const m = bylineText.match(re);
        if (m) { brand = plausibleBrand(m[1], title); if (brand) { brandSource = "byline"; break; } }
      }
    }
    if (!brand) {
      const b = pick(details, [/^brand$/i, /^brand name$/i, /^marke$/i, /^marque$/i, /^marca$/i, /^manufacturer$/i, /^hersteller$/i, /^fabricant$/i]);
      brand = plausibleBrand(b, title);
      if (brand) brandSource = "details";
    }
    const storeHref = byEl && byEl.getAttribute("href") ? new URL(byEl.getAttribute("href"), location.origin).toString() : "";

    // Stok
    const availability = textSel(["#availability span", "#availability", "#outOfStock .a-color-price", "#availabilityInsideBuyBox_feature_div", "#exports_desktop_outOfStock_buybox_message_feature_div"]);
    const addToCart = !!document.querySelector("#add-to-cart-button, input[name='submit.add-to-cart'], #add-to-cart-button-ubb");
    const buyNow = !!document.querySelector("#buy-now-button");
    const unavailable = /currently unavailable|out of stock|derzeit nicht verfügbar|actuellement indisponible|non disponibile|no disponible/i.test(availability);
    const seeAll = !!document.querySelector("#buybox-see-all-buying-choices, #buybox-see-all-buying-choices-announce");

    // Prime
    const root = buyboxRoot();
    const primeSig = [];
    if (root.querySelector("i.a-icon-prime, .a-icon-prime, #prime-badge, [aria-label='Amazon Prime'], #primeSavingsUpsellCaption_feature_div i")) primeSig.push("buybox_icon");
    const delivery = textSel(["#mir-layout-DELIVERY_BLOCK-slot-PRIMARY_DELIVERY_MESSAGE_LARGE", "#deliveryBlockMessage", "#mir-layout-DELIVERY_BLOCK", "#ddmDeliveryMessage"]);
    if (/\bprime\b/i.test(delivery)) primeSig.push("delivery_text");
    if (document.querySelector("#primeSavingsUpsellAccordionRow, #prime-upsell-accordion-row")) primeSig.push("prime_accordion");

    // Diğer teklifler
    const otherText = textSel(["#olpLinkWidget_feature_div", "#dynamic-aod-ingress-box", "#aod-ingress-link", ".olp-text-box", "#buybox-see-all-buying-choices"]);
    const otherM = otherText.match(/(?:\((\d+)\))?\s*(?:from|ab|à partir de|da|desde)\s*([$€£¥]\s?[\d.,]+|[\d.,]+\s?€)/i);

    // Kupon
    let coupon = "";
    for (const e of document.querySelectorAll("#couponBadgeRegularVpc, #couponBadge, #vpcButton, #promoPriceBlockMessage_feature_div, [id^='couponText'], #applicable_promotion_list_sec, #couponFeature")) {
      const t = textOf(e);
      if (/coupon|gutschein|coupon/i.test(t)) { coupon = t.slice(0, 160); break; }
    }

    // Puan, yorum, satış
    const ratingRaw = (document.querySelector("#acrPopover") || {}).getAttribute?.("title") ||
      textSel(["#acrPopover .a-icon-alt", "#averageCustomerReviews .a-icon-alt", "[data-hook='rating-out-of-text']"]);
    const reviewRaw = textSel(["#acrCustomerReviewText", "[data-hook='total-review-count']"]);
    const boughtRaw = textSel(["#social-proofing-faceout-title-tk_bought", "#socialProofingAsinFaceout_feature_div"]);
    const boughtM = boughtRaw.match(/(\d[\d.,]*\s*[KkMm]?\+?)\s*(?:bought|mal|achetés|acquistati|comprados)/i);

    // Satış sırası
    const rankText = pick(details, [/best ?sellers? rank/i, /amazon bestsellers rank/i, /bestseller-rang/i, /classement des meilleures ventes/i, /posizione nella classifica/i, /clasificación en los más vendidos/i]);
    const ranks = [];
    const rankClean = rankText.replace(/\([^)]*\)/g, " ");
    for (const m of rankClean.matchAll(/(?:#|nr\.\s?|n\.\s?|nº\s?)?([\d][\d.,]*)\s+(?:in|en|dans|in)\s+([^#(]+?)(?=\s*\(|\s*#|\s*nr\.|$)/gi)) {
      ranks.push({ rank: parseCount(m[1]), category: clean(m[2]) });
    }

    // Kategori yolu
    const categoryPath = [...document.querySelectorAll("#wayfinding-breadcrumbs_feature_div ul li a, #wayfinding-breadcrumbs_container ul li a")]
      .map(a => clean(a.textContent)).filter(Boolean);

    // Rozetler
    const zeitgeist = textSel(["#zeitgeistBadge_feature_div", ".badge-wrapper", "#bestSellerBadge"]);
    const acBadge = textSel(["#acBadge_feature_div", "#acBadge_ourChoice"]);

    // Madde madde özellikler
    const bullets = [];
    document.querySelectorAll("#feature-bullets ul li:not(#replacementPartsFitmentBullet) span.a-list-item, " +
      "#productFactsDesktopExpander ul li span.a-list-item, #productFactsDesktop_feature_div ul li span.a-list-item")
      .forEach(e => { const t = textOf(e); if (t && t.length > 2 && !bullets.includes(t)) bullets.push(t); });

    const seller = sellerInfo();
    const price = priceInfo();
    const variations = variationInfo(finalAsin);

    return {
      asin: requestedAsin,
      page_ok: true,
      final_asin: finalAsin,
      redirected: finalAsin !== requestedAsin,

      // EN KRİTİK
      ...seller,
      in_stock: (addToCart || buyNow) && !unavailable,
      add_to_cart_present: addToCart,
      buybox_present: addToCart || buyNow,
      see_all_buying_options: seeAll,
      availability_text: availability || null,
      ...price,

      // MARKA
      brand: brand || null,
      brand_source: brandSource,
      byline_text: bylineText || null,
      store_link: storeHref && /\/stores\//.test(storeHref) ? storeHref : (storeHref || null),
      manufacturer: pick(details, [/^manufacturer$/i, /^hersteller$/i, /^fabricant$/i, /^produttore$/i, /^fabricante$/i]) || null,

      // DİĞER
      title: title || null,
      prime: primeSig.length > 0,
      prime_signals: primeSig,
      delivery_text: delivery || null,
      other_offers_from: otherM ? parseNum(otherM[2]) : null,
      other_offers_count: otherM && otherM[1] ? parseInt(otherM[1], 10) : null,
      other_offers_text: otherText ? otherText.slice(0, 200) : null,
      coupon: coupon || null,
      category_path: categoryPath,
      bought_past_month: boughtM ? parseCount(boughtM[1]) : null,
      bought_past_month_text: boughtM ? clean(boughtRaw) : null,
      rating: ratingRaw ? parseNum((String(ratingRaw).match(/^\s*(\d+[.,]\d|\d)/) || [])[1]) : null,
      review_count: reviewRaw ? parseCount(reviewRaw) : null,
      sales_rank: ranks.length ? ranks[0].rank : null,
      sales_rank_text: rankText ? rankText.slice(0, 300) : null,
      sales_ranks: ranks,
      best_seller: /best ?seller|bestseller/i.test(zeitgeist),
      best_seller_text: zeitgeist || null,
      amazons_choice: /amazon'?s\s*choice/i.test(acBadge),
      weight_text: pick(details, [/^item weight$/i, /^weight$/i, /^artikelgewicht$/i, /^poids de l'article$/i, /weight/i]) || null,
      dimensions_text: pick(details, [/^product dimensions$/i, /^item dimensions/i, /^produktabmessungen$/i, /dimensions/i]) || null,
      package_dimensions_text: pick(details, [/^package dimensions$/i, /^verpackungsabmessungen$/i]) || null,
      upc: pick(details, [/^upc$/i]) || null,
      ean: pick(details, [/^ean$/i, /^gtin$/i]) || null,
      model_number: pick(details, [/^item model number$/i, /^model number$/i, /^modellnummer$/i, /^model name$/i, /^model$/i]) || null,
      part_number: pick(details, [/^part number$/i, /^manufacturer part number$/i, /^teilenummer$/i]) || null,
      date_first_available: pick(details, [/^date first available$/i, /^im angebot von amazon/i]) || null,
      bullet_points: bullets.slice(0, 20),
      images: images(),
      ...variations,
      details,

      url: `${location.origin}/dp/${requestedAsin}`,
      marketplace: location.host,
      scanned_at: new Date().toISOString(),
      client_version: chrome.runtime.getManifest().version
    };
  }

  function notFoundItem(asin, note) {
    return {
      asin, page_ok: false, page_note: note,
      final_url: location.href,
      marketplace: location.host,
      scanned_at: new Date().toISOString(),
      client_version: chrome.runtime.getManifest().version
    };
  }
  const isNotFoundPage = () =>
    /page not found|404|seite nicht gefunden|page introuvable|pagina non trovata|página no encontrada/i.test(document.title) ||
    /sorry! we couldn'?t find that page|looking for something\?|we're sorry\. the web address you entered/i.test(clean(document.body ? document.body.textContent : "").slice(0, 5000)) ||
    !!document.querySelector("img[alt*='Dogs of Amazon' i], a[href*='/dogsofamazon']");

  // ---------------- İNSAN GİBİ GEZİNME ----------------
  async function browseLikeHuman(totalMs) {
    const behavior = document.hidden ? "auto" : "smooth";
    const H = () => document.body.scrollHeight || 3000;
    const steps = Math.floor(rand(4, 9));
    const stepMs = totalMs / (steps + 1);
    let y = 0;
    for (let i = 0; i < steps; i++) {
      if (!(await stillRunning())) return false;
      y = Math.min(H() * rand(0.55, 0.85), y + H() * rand(0.06, 0.18));
      if (Math.random() < 0.2) y = Math.max(0, y - rand(150, 450)); // ara sıra yukarı
      window.scrollTo({ top: y, behavior });
      await sleep(stepMs * rand(0.6, 1.4));
    }
    if (Math.random() < 0.5) { window.scrollTo({ top: rand(0, 400), behavior }); await sleep(rand(400, 1200)); }
    return true;
  }

  // ---------------- DURUM MAKİNESİ ----------------
  // İş (job): {asin, id?, productId?, market?} — id veri işi (ScanRequest), productId stok işi (Product)
  const jobKey = (j) => j.productId || j.id || j.asin;

  async function loadState() {
    const raw = await get(["mode", "running", "pPhase", "pQueue", "pCurrent", "pBuffer", "pResumeAt", "pSinceBreak", "pStats",
      ...L.SETTING_META_KEYS, ...P_KEYS]);
    // sunucu temposu varsayılanın yerine geçer, kullanıcının elle değiştirdiği ise ikisinin üstündedir
    const s = L.effective(raw, P_KEYS, P_DEFAULTS);
    return Object.assign(s, {
      mode: raw.mode || "collector",
      running: !!raw.running,
      phase: raw.pPhase || "fetch",
      queue: raw.pQueue || [],
      current: raw.pCurrent || null,
      buffer: raw.pBuffer || [],
      resumeAt: raw.pResumeAt || null,
      sinceBreak: raw.pSinceBreak || 0,
      stats: raw.pStats || {}
    });
  }

  // Biriken sonuçları sendSize'lık paketler hâlinde gönder (all=true ise kalanı da gönder).
  // Tampondaki her kayıt sunucu biçiminde hazırdır: {kind: "product" | "stock", body}
  async function flush(all) {
    let { pBuffer = [], pStats = {}, pSendSize } = await get(["pBuffer", "pStats", "pSendSize"]);
    const size = Math.max(1, Number(pSendSize) || P_DEFAULTS.pSendSize);
    let sentAny = false;
    while (pBuffer.length >= size || (all && pBuffer.length)) {
      const chunk = pBuffer.slice(0, size);
      await sleep(rand(400, 1500));
      const r = await bg({ type: "PRODUCT_RESULTS", items: chunk });
      if (!r.ok) {
        pStats.sendErrors = (pStats.sendErrors || 0) + 1;
        log(`${chunk.length} sonuç gönderilemedi (${r.error}). Bekletiliyor, sonra tekrar denenecek.`);
        await set({ pStats });
        if (r.status === 403 || r.status === 401) return { forbidden: r.error };
        break;
      }
      pBuffer = pBuffer.slice(chunk.length);
      pStats.sent = (pStats.sent || 0) + chunk.length;
      pStats.saved = (pStats.saved || 0) + ((r.data && r.data.saved) || 0);
      await set({ pBuffer, pStats });
      log(`${chunk.length} sonuç gönderildi (sunucu kaydetti: ${(r.data && r.data.saved) ?? "?"}).`);
      sentAny = true;
    }
    return { sentAny };
  }

  async function stopWithError(msg) {
    await set({ running: false });
    badge(msg);
    return "stop";
  }

  async function fetchBatch(s) {
    const f = await flush(true);
    if (f.forbidden) return stopWithError("Sunucu bu anahtarla bu moda izin vermedi: " + f.forbidden);
    await sleep(rand(1500, 4000));
    const what = s.mode === "stock" ? "ürün" : "ASIN";
    badge(`Sunucudan ${s.pBatchSize} ${what} isteniyor…`);
    const r = await bg({ type: "PRODUCT_NEXT", count: s.pBatchSize });
    if (!r.ok) {
      if (r.status === 403 || r.status === 401) return stopWithError("Sunucu reddetti: " + r.error);
      const ms = rand(180, 360) * 1000;
      await set({ pPhase: "empty", pResumeAt: Date.now() + ms });
      log(`${what} alınamadı (${r.error}). ${fmtClock(ms)} dk sonra tekrar denenecek.`);
      return "next";
    }
    const seen = new Set();
    const jobs = [];
    for (const j of (r.data && r.data.items) || []) {
      const asin = String(j.asin || "").trim().toUpperCase();
      if (!ASIN_RE.test(asin)) continue;
      const job = { asin, id: j.id || null, productId: j.productId || null, market: j.market || null };
      if (seen.has(jobKey(job))) continue;
      seen.add(jobKey(job));
      jobs.push(job);
    }
    if (!jobs.length) {
      // Sunucu eklentiyi dinlendiriyor / CAPTCHA'da: döngü başındaki durum beklemesi mesajı gösterir
      if (r.data && r.data.status && r.data.status !== "active") return "next";
      const ms = 300 * 1000 * rand(1, 1.25);
      await set({ pPhase: "empty", pResumeAt: Date.now() + ms });
      log(`Kuyruk boş. ${fmtClock(ms)} dk sonra tekrar sorulacak.`);
      return "next";
    }
    const first = rand(s.pOpenMin, s.pOpenMax) * 1000;
    await set({ pQueue: jobs, pPhase: "open", pResumeAt: Date.now() + first, pSinceBreak: 0 });
    log(`${jobs.length} ${what}'lik parti alındı. İlk ürün ${sec(first)} sn sonra açılacak.`);
    return "next";
  }

  async function openNext(s) {
    if (!s.queue.length) {
      // Parti bitti: kalanları gönder, mola ver
      const f = await flush(true);
      if (f.forbidden) return stopWithError("Sunucu reddetti: " + f.forbidden);
      const ms = rand(s.pBatchRestMin, s.pBatchRestMax) * 1000;
      await set({ pPhase: "rest", pResumeAt: Date.now() + ms, pCurrent: null });
      log(`Parti tamamlandı. ${sec(ms)} sn mola, sonra yeni parti istenecek.`);
      return "next";
    }
    const job = s.queue[0];
    const asin = job.asin;
    const left = (s.resumeAt || 0) - Date.now();
    if (left > 0) {
      const ok = await waitMs(left, (l) => `Sıradaki ürün ${asin} — ${fmtClock(l)} (partide ${s.queue.length} kaldı)`);
      if (!ok) { badge("Durduruldu.", 3000); return "stop"; }
    }
    // Ürün sayfası eklentinin sitesinde açılır (US → amazon.com, UK → amazon.co.uk)
    const { agentMarket } = await get("agentMarket");
    const base = L.domainFor(job.market || agentMarket) || location.origin;
    await set({ pCurrent: job, pPhase: "read", pResumeAt: null });
    badge(`${asin} açılıyor…`, 0, true);
    location.href = `${base}/dp/${asin}?psc=1`;
    return "stop";
  }

  async function readPage(s) {
    const job = s.current;
    if (!job) { await set({ pPhase: "open" }); return "next"; }
    const asin = job.asin;

    beat();
    const hit = await waitForAny(["#productTitle", "#title", "#ebooksProductTitle", "img[alt*='Dogs of Amazon' i]"], 25000);
    // CAPTCHA / "alışverişe devam et" sayfası: DOKUNMA, çalışmayı bekle, insan geçsin
    if (await L.gate()) return "stop";

    const hasTitle = !!document.querySelector("#productTitle, #title, #ebooksProductTitle");
    if (!hasTitle && !isNotFoundPage()) {
      // Sayfa takıldı/yarım yüklendi: bir kez yenile
      const { pRetry = {} } = await get("pRetry");
      if ((pRetry.asin === asin ? pRetry.n : 0) < 1) {
        await set({ pRetry: { asin, n: 1 } });
        log(`${asin}: sayfa tam yüklenmedi, bir kez yenileniyor.`);
        await sleep(rand(1500, 3500));
        location.reload();
        return "stop";
      }
    }
    await set({ pRetry: {} });

    let item;
    if (hit && !isNotFoundPage() && hasTitle) {
      await sleep(rand(1500, 4000));                       // sayfaya bakma
      const readMs = rand(s.pReadMin, s.pReadMax) * 1000;
      badge(`${asin} okunuyor (${sec(readMs)} sn)`, 0, true);
      if (!(await browseLikeHuman(readMs))) { badge("Durduruldu.", 3000); return "stop"; }
      await sleep(rand(500, 1500));
      try { item = extractProduct(asin); }
      catch (e) { item = { ...notFoundItem(asin, "parse_error"), page_ok: true, error: e.message }; }
    } else {
      item = notFoundItem(asin, isNotFoundPage() ? "404" : "no_product_title");
    }

    // Sunucu biçimine çevir: veri → requests/results, stok → stock/results
    const entry = s.mode === "stock" ? L.mapStock(job, item) : L.mapProduct(job, item);
    const { pBuffer = [], pQueue = [], pStats = {}, pSinceBreak = 0 } = await get(["pBuffer", "pQueue", "pStats", "pSinceBreak"]);
    pBuffer.push(entry);
    pStats.read = (pStats.read || 0) + 1;
    if (!item.page_ok) pStats.notFound = (pStats.notFound || 0) + 1;
    const queue = pQueue.filter(j => jobKey(j) !== jobKey(job));
    const sinceBreak = pSinceBreak + 1;
    const pLast = { asin, page_ok: item.page_ok, sold_by: item.sold_by, ships_from: item.ships_from, price: item.price,
      brand: item.brand, brand_source: item.brand_source, in_stock: item.in_stock, variations: (item.variation_asins || []).length };
    await set({ pBuffer, pQueue: queue, pStats, pLast, pCurrent: null });
    log(item.page_ok
      ? `${asin}: satıcı "${item.sold_by || "-"}", gönderen "${item.ships_from || "-"}", fiyat ${item.price ?? "-"}, marka "${item.brand || "-"}"`
      : `${asin}: sayfa açılmadı (${item.page_note}).`);

    const f = await flush(false);
    if (f.forbidden) return stopWithError("Sunucu reddetti: " + f.forbidden);

    // Sıradaki ürün için bekleme (+ her N üründe ek kısa mola)
    let wait = rand(s.pOpenMin, s.pOpenMax) * 1000;
    let extra = 0;
    if (sinceBreak >= s.pBreakEvery) { extra = rand(s.pBreakMin, s.pBreakMax) * 1000; wait += extra; }
    await set({ pPhase: "open", pResumeAt: Date.now() + wait, pSinceBreak: extra ? 0 : sinceBreak });
    if (extra) log(`${s.pBreakEvery} ürün okundu, ${sec(extra)} sn ek mola veriliyor.`);
    return "next";
  }

  async function doWait(s) {
    const left = (s.resumeAt || 0) - Date.now();
    const label = s.phase === "rest" ? "Parti bitti, mola" : "Kuyruk boş, tekrar sorulacak";
    if (left > 0) {
      const ok = await waitMs(left, (l) => `${label}: ${fmtClock(l)}`);
      if (!ok) { badge("Beklerken durduruldu.", 4000); return "stop"; }
    }
    await set({ pPhase: "fetch", pResumeAt: null });
    return "next";
  }

  async function loop(source) {
    if (busy) return;
    busy = true;
    try {
      for (let steps = 0; steps < 50;) {
        const s = await loadState();
        if (!isProductMode(s.mode)) return; // ASIN Toplayıcı modu content.js'de çalışır
        if (!s.running) { if (source === "start") log("Çalışma durumu kapalı göründü."); return; }
        if (await L.gate()) return;           // Amazon doğrulaması bekliyor: nöbet (lean-shared) devam ettirir
        const pausedMsg = await L.pauseStep(); // sunucu dinlendiriyor / CAPTCHA'da: bekle, sayma
        if (pausedMsg) { badge(pausedMsg, 0, true); continue; }
        steps++;
        let r;
        switch (s.phase) {
          case "fetch": r = await fetchBatch(s); break;
          case "open": r = await openNext(s); break;
          case "read": r = await readPage(s); break;
          case "rest": case "empty": r = await doWait(s); break;
          default: await set({ pPhase: "fetch" }); r = "next";
        }
        if (r !== "next") return;
      }
    } catch (e) {
      console.error("[Oto Arama • Veri]", e);
      badge("Hata: " + e.message);
    } finally {
      busy = false;
    }
  }

  // Test ve hata ayıklama için dışarı aç
  window.__otoUrunExtract = extractProduct;

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "START") get("mode").then(({ mode }) => { if (isProductMode(mode)) { log("Başlat komutu alındı (" + (mode === "stock" ? "Stok Kontrol" : "Veri Gönderici") + ")."); loop("start"); } });
  });

  L.onResume(() => loop("resume"));   // doğrulama geçilince taze iş alarak devam
  loop("load");
})();
