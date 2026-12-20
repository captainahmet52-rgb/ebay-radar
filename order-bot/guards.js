// Lean Automation SİPARİŞ BOTU — saf korumalar (DOM yok, chrome yok).
// Hem arka plan (importScripts) hem içerik betiği (manifest'te order.js'den önce) hem testler kullanır;
// globalThis.LeanBotGuards'a yazar. Şüphede hep "alma": para tarafında fail-closed.
(function () {
  const DOMAINS = { US: "https://www.amazon.com", UK: "https://www.amazon.co.uk" };

  /** Yalnız "US" | "UK"; varsayılan YOK. */
  function parseMarket(v) {
    return v === "US" || v === "UK" ? v : null;
  }

  /** Panelin verdiği görev botun ülkesine ve o ülkenin Amazon adresine ait mi? Değilse Amazon AÇILMAZ. */
  function taskAllowed(task, market) {
    const m = parseMarket(market);
    if (!m) return { ok: false, error: "Bot ülkesi seçilmemiş — sipariş verilmedi" };
    if (!task || task.market !== m) return { ok: false, error: `Görev ${task && task.market} siparişi, bu bot ${m} botu — sipariş verilmedi` };
    if (task.domain !== DOMAINS[m]) return { ok: false, error: `Görev adresi (${task.domain || "yok"}) beklenen ${DOMAINS[m]} değil — sipariş verilmedi` };
    return { ok: true };
  }

  function originMatches(origin, task) {
    return Boolean(task && task.domain && origin === task.domain);
  }

  const ASIN_RE = /^[A-Z0-9]{10}$/;
  /** Sayfadaki GERÇEK ürün: input#ASIN değeri, yoksa URL'deki /dp/ASIN. Okunamazsa null. */
  function pageAsin(inputValue, pathname) {
    const v = String(inputValue || "").trim().toUpperCase();
    if (ASIN_RE.test(v)) return v;
    const m = /\/(?:dp|gp\/product)\/([A-Za-z0-9]{10})(?:[/?]|$)/.exec(String(pathname || ""));
    return m ? m[1].toUpperCase() : null;
  }
  function asinMatches(page, wanted) {
    return Boolean(page && wanted && String(page).toUpperCase() === String(wanted).toUpperCase());
  }

  function quantityIsOne(v) {
    return String(v == null ? "" : v).trim() === "1";
  }

  // Simge/kod → para birimi. Tanınmayan (€, CDN$, EUR…) hiçbir zaman eşleşmez.
  const SYMBOL_CURRENCY = { "$": "USD", "US$": "USD", USD: "USD", "£": "GBP", GBP: "GBP" };
  const MONEY_RE = /([A-Za-z]{0,4}[$£€¥]|[A-Z]{3})\s?(\d[\d,]*\.\d{2})/;
  /** Metindeki ilk tutar, YALNIZ simgesi görev para birimiyle uyuşuyorsa; yoksa null (sipariş verilmez). */
  function parseTotal(text, currency) {
    const m = MONEY_RE.exec(String(text || ""));
    if (!m) return null;
    if (SYMBOL_CURRENCY[m[1].toUpperCase()] !== currency) return null;
    const n = Number(m[2].replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  const alnum = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  /** Ödeme sayfasında alıcı adı + TAM posta kodu var mı? UK: tüm postcode (boşluksuz); US: 5 hane. */
  function addressMatches(text, shipTo, market) {
    const page = alnum(text);
    const name = alnum(shipTo && shipTo.name).slice(0, 12);
    const full = alnum(shipTo && shipTo.zip);
    const zip = market === "US" ? full.slice(0, 5) : full;
    if (!name || !zip || (market === "US" && zip.length < 5)) return false;
    return page.includes(name) && page.includes(zip);
  }

  /** "Siparişi ver"e basıldıysa sonuç belirsizdir: kesin=true gelse bile iade+tekrar denenmez. */
  function decideCertain(step, certain) {
    if (step === "placing" || step === "placed_wait") return false;
    return certain === undefined ? true : Boolean(certain);
  }

  /** Aynı anahtar için yalnız bir kez true döner (senkron — iki kopya aynı anda gelse biri kazanır). */
  function makeOnceLock() {
    const taken = new Set();
    return {
      tryAcquire(key) {
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      },
    };
  }

  globalThis.LeanBotGuards = { DOMAINS, parseMarket, taskAllowed, originMatches, pageAsin, asinMatches, quantityIsOne, parseTotal, addressMatches, decideCertain, makeOnceLock };
})();
