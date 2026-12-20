// Lean Automation SİPARİŞ BOTU — içerik betiği (amazon.com + amazon.co.uk sayfalarında çalışır).
// Yalnız background'un bu SEKMEYE verdiği görev varsa bir şey yapar. Adımlar:
//   address  → /a/addresses/add: alıcı adresini doldur, varsayılan yap, kaydet
//   buy      → /dp/ASIN: ürün bu bölgede stokta değilse listedeki SIRADAKİ POSTA KODUNU
//              "Deliver to"ya girip tekrar bakar; bulunca adet 1, "Şimdi Al"
//   checkout → ödeme sayfası: adres alıcı mı (ad + posta kodu)? GERÇEK toplamı panele bildir
//              → panel kurala göre parayı çeker ve izin verirse "Siparişi ver"
//   thankyou → sipariş numarasını oku → panele bildir
// CAPTCHA'ya DOKUNULMAZ: CAPTCHA sayfası görülürse görev kesin hata ile biter.
(() => {
  if (window.__laOrderBot) return;
  window.__laOrderBot = true;
  const G = globalThis.LeanBotGuards; // guards.js (manifest'te önce yüklenir)

  const send = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false }));
      } catch {
        resolve({ ok: false });
      }
    });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const path = location.pathname + location.search;
  const pageText = () => (document.body ? document.body.innerText : "");
  const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  async function waitFor(fn, timeout = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(400);
    }
    return null;
  }

  // React/Amazon formlarında değer: yerel setter + olaylar (yoksa form boş sanar)
  function setValue(el, value) {
    if (!el) return false;
    const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    return true;
  }

  function selectOption(select, wanted) {
    if (!select) return false;
    const w = norm(wanted);
    const opt = [...select.options].find((o) => norm(o.value) === w || norm(o.textContent) === w);
    return opt ? setValue(select, opt.value) : false;
  }

  const US_STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
    DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
    IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
    MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
    NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
    NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
    RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
    VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
    PR: "Puerto Rico",
  };

  // ── Üst şerit (kullanıcı ne olduğunu görsün, iptal edebilsin) ──────────────
  function banner(text, tone = "info") {
    if (window.top !== window) return; // iframe'de şerit açma
    let el = document.getElementById("la-bot-banner");
    if (!el) {
      el = document.createElement("div");
      el.id = "la-bot-banner";
      el.style.cssText =
        "position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:10px 16px;font:600 14px/1.4 system-ui,sans-serif;color:#fff;display:flex;gap:12px;align-items:center;justify-content:space-between;box-shadow:0 2px 12px rgba(0,0,0,.3)";
      const span = document.createElement("span");
      span.id = "la-bot-text";
      const btn = document.createElement("button");
      btn.textContent = "İptal";
      btn.style.cssText = "background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:8px;padding:6px 12px;cursor:pointer;font:600 13px system-ui";
      btn.addEventListener("click", () => send({ action: "BOT_FINISH_TASK", result: { ok: false, error: "VDS'te elle iptal edildi" } }).then(() => el.remove()));
      el.append(span, btn);
      document.documentElement.appendChild(el);
    }
    el.style.background = tone === "error" ? "#b91c1c" : tone === "warn" ? "#b45309" : "#6d28d9";
    document.getElementById("la-bot-text").textContent = `Sipariş Botu — ${text}`;
  }

  const fail = (error, certain) => send({ action: "BOT_FINISH_TASK", result: { ok: false, error, certain } });
  /** Sunucu siparişi zaten Kaptan'a döndürdü (fiyat/bakiye) — yalnız görevi kapat. */
  const handled = (error) => send({ action: "BOT_FINISH_TASK", result: { ok: false, error, handled: true } });

  function isCaptcha() {
    return Boolean(
      document.querySelector('form[action*="validateCaptcha"], #captchacharacters') ||
        /enter the characters you see below|type the characters you see in this image/i.test(pageText().slice(0, 2000))
    );
  }
  const update = (patch) => send({ action: "BOT_UPDATE_TASK", patch });
  // Görünür mü (gizli/boyutsuz öğe sayılmaz)
  const isVisible = (el) => Boolean(el && el.getClientRects().length > 0);

  // ── 1) Adres ─────────────────────────────────────────────────────────────────
  async function doAddress(task) {
    const s = task.shipTo;
    banner(`Alıcı adresi ekleniyor: ${s.name}, ${s.city}`);
    const name = await waitFor(() => document.getElementById("address-ui-widgets-enterAddressFullName"));
    if (!name) return fail("Amazon adres formu açılmadı (giriş yapılmış mı?)");

    const country = document.getElementById("address-ui-widgets-countryCode-dropdown-nativeId");
    const countryCode = s.country === "UK" ? "GB" : s.country;
    if (country && countryCode) {
      selectOption(country, countryCode);
      await sleep(1200); // ülke değişince form yeniden çizilir
    }
    setValue(document.getElementById("address-ui-widgets-enterAddressFullName"), s.name || "");
    setValue(document.getElementById("address-ui-widgets-enterAddressPhoneNumber"), s.phone || "");
    setValue(document.getElementById("address-ui-widgets-enterAddressLine1"), s.line1 || "");
    setValue(document.getElementById("address-ui-widgets-enterAddressLine2"), s.line2 || "");
    setValue(document.getElementById("address-ui-widgets-enterAddressCity"), s.city || "");
    setValue(document.getElementById("address-ui-widgets-enterAddressPostalCode"), s.zip || "");
    const stateSelect = document.getElementById("address-ui-widgets-enterAddressStateOrRegion-dropdown-nativeId");
    const stateInput = document.getElementById("address-ui-widgets-enterAddressStateOrRegion");
    if (stateSelect && s.state) {
      if (!selectOption(stateSelect, s.state)) selectOption(stateSelect, US_STATES[String(s.state).toUpperCase()] || s.state);
    } else if (stateInput) {
      setValue(stateInput, s.state || "");
    }
    const def = document.getElementById("address-ui-widgets-use-as-my-default");
    if (def && !def.checked) def.click(); // "Şimdi Al" bu adrese gitsin

    await update({ step: "address_submitted" });
    const submit =
      document.querySelector("#address-ui-widgets-form-submit-button input") ||
      document.querySelector("#address-ui-widgets-form-submit-button-announce")?.closest("span")?.querySelector("input") ||
      document.getElementById("address-ui-widgets-form-submit-button");
    if (!submit) return fail("Adres kaydet butonu bulunamadı");
    submit.click();

    // Aynı sayfada kalırsak: öneri ekranı ya da hata
    await sleep(4000);
    if (location.pathname.includes("/a/addresses/add")) {
      const suggestion = document.querySelector(
        'input[name="address-ui-widgets-saveOriginalOrSuggestedAddress"], #address-ui-widgets-original-address-block_id-announce'
      );
      if (suggestion) {
        suggestion.click();
        return;
      }
      const err = document.querySelector(".a-alert-error .a-alert-content, .a-box-inner .a-alert-content");
      if (err && err.textContent.trim()) return fail(`Adres kaydedilemedi: ${err.textContent.trim().slice(0, 200)}`);
    }
  }

  // ── 2) Ürün sayfası: stok yoksa posta kodu değiştir, sonra Şimdi Al ─────────
  const UNAVAILABLE_RE =
    /currently unavailable|temporarily out of stock|out of stock|cannot be (?:shipped|dispatched|delivered) to your (?:selected )?(?:delivery )?location|(?:doesn't|does not|can't|cannot) (?:ship|deliver|be delivered) to|not available for (?:delivery|shipping|dispatch) to|isn't available (?:at|in|for)|this item is not available/i;

  function productUnavailable() {
    if (document.getElementById("outOfStock") || document.getElementById("exports_desktop_undeliverable_buybox")) return true;
    const box = document.getElementById("desktop_buybox") || document.getElementById("buybox") || document.getElementById("availability");
    const text = box ? box.innerText : pageText().slice(0, 6000);
    return UNAVAILABLE_RE.test(text);
  }

  /** "Deliver to" kutusuna posta kodu girer (Amazon'un kendi konum seçicisi). */
  async function setDeliveryZip(zip) {
    const opener = document.getElementById("nav-global-location-popover-link") || document.getElementById("glow-ingress-block");
    if (!opener) return false;
    opener.click();
    const input = await waitFor(() => document.getElementById("GLUXZipUpdateInput"), 8000);
    if (!input) return false;
    setValue(input, zip);
    const apply =
      document.querySelector("#GLUXZipUpdate input") ||
      document.querySelector('#GLUXZipUpdate [type="submit"]') ||
      document.getElementById("GLUXZipUpdate");
    if (!apply) return false;
    apply.click();
    await sleep(2500);
    const done = document.querySelector(
      '#GLUXConfirmClose, input[name="glowDoneButton"], .a-popover-footer #GLUXConfirmClose-announce, button[name="glowDoneButton"]'
    );
    if (done) done.click();
    await sleep(1500);
    return true;
  }

  async function doBuy(task) {
    await waitFor(() => document.getElementById("buy-now-button") || document.getElementById("availability") || document.getElementById("outOfStock"), 12000);
    // YANLIŞ ÜRÜN koruması: sayfadaki GERÇEK ASIN siparişteki ile aynı olmalı (Amazon başka ürüne yönlendirmiş olabilir)
    const shownAsin = G.pageAsin(document.querySelector('input#ASIN, input[name="ASIN"]')?.value, location.pathname);
    if (!G.asinMatches(shownAsin, task.asin)) {
      return fail(`Sayfadaki ürün (${shownAsin || "ASIN okunamadı"}) siparişteki ürün (${task.asin}) değil — sipariş verilmedi`, true);
    }
    if (isVisible(document.getElementById("usedOnlyBuybox"))) {
      return fail("Ürünün yalnız ikinci el (used) teklifi var — sipariş verilmedi", true);
    }
    const buyBtn = document.getElementById("buy-now-button");
    if (!buyBtn || productUnavailable()) {
      const zips = Array.isArray(task.zips) ? task.zips : [];
      const i = task.zipIndex || 0;
      if (i < zips.length) {
        const zip = zips[i];
        banner(`Bu bölgede stokta yok — posta kodu ${zip} deneniyor (${i + 1}/${zips.length})`, "warn");
        await update({ zipIndex: i + 1, zipUsed: zip });
        const ok = await setDeliveryZip(zip);
        if (!ok) return fail(`Posta kodu kutusu açılamadı (${zip}) — sipariş verilmedi`, true);
        location.reload();
        return;
      }
      const tried = zips.length ? ` (denenen posta kodları: ${zips.join(", ")})` : " (posta kodu listesi boş)";
      return fail(`Ürün stokta değil / bu adrese gönderilemiyor${tried}`, true);
    }
    banner(task.zipUsed ? `Posta kodu ${task.zipUsed}'de stokta ✓ — 'Şimdi Al'` : "Ürün sayfası — 'Şimdi Al' tıklanıyor");
    const qty = document.getElementById("quantity");
    if (qty) {
      selectOption(qty, "1");
      // Adet GERÇEKTEN 1 mi? (seçenek yoksa / seçim tutmadıysa 2+ adet alınmasın)
      if (!G.quantityIsOne(qty.value)) return fail(`Adet 1 yapılamadı (şu an: ${qty.value || "boş"}) — sipariş verilmedi`, true);
    }
    await update({ step: "checkout" });
    buyBtn.click();
  }

  // ── 3) Ödeme sayfası: adres + toplam kontrolü, sonra sipariş ────────────────
  // Ad + TAM posta kodu (UK: tüm postcode, US: 5 hane)
  function addressLooksRight(task) {
    return G.addressMatches(pageText(), task.shipTo, task.market);
  }

  /**
   * Ödeme sayfasındaki sipariş toplamı. Para simgesi görevin para birimiyle (USD→$, GBP→£) uyuşmazsa ya da
   * okunamazsa null — o zaman sipariş VERİLMEZ.
   */
  function readOrderTotal(currency) {
    const el = document.querySelector(
      "#subtotals-marketplace-table .grand-total-price, .grand-total-price, #turbo-checkout-panel-container .grand-total-price"
    );
    const fromEl = el ? G.parseTotal(el.textContent, currency) : null;
    if (fromEl) return fromEl;
    const m = pageText().match(/order total[:\s]*([^\n]{0,24})/i);
    return m ? G.parseTotal(m[1], currency) : null;
  }

  async function doCheckout(task) {
    await waitFor(() => /place your order|buy now|place order/i.test(pageText()), 20000);
    if (!addressLooksRight(task)) {
      return fail(`Teslimat adresi alıcı değil (${task.shipTo.name}, ${task.shipTo.zip}) — sipariş verilmedi`, true);
    }
    if (/cannot be (?:shipped|dispatched|delivered) to|(?:doesn't|does not) (?:ship|deliver) to/i.test(pageText())) {
      return fail("Ödeme sayfası: ürün alıcının adresine gönderilemiyor — sipariş verilmedi", true);
    }
    const total = await waitFor(() => readOrderTotal(task.currency), 10000);
    if (!total) return fail(`Ödeme sayfasında toplam okunamadı ya da para birimi beklenenle (${task.currency}) uyuşmuyor — sipariş verilmedi`, true);
    const btn = await waitFor(() =>
      document.querySelector(
        '#submitOrderButtonId input, input[name="placeYourOrder1"], #placeYourOrder input, #bottomSubmitOrderButtonId input, #turbo-checkout-pyo-button'
      )
    );
    if (!btn) return fail("'Siparişi ver' butonu bulunamadı", true);

    // Çift çalışma: bu sayfa hem ana çerçevede hem iframe'de çalışabilir — yalnız BİR kopya devam eder.
    // Kilidi alamayan kopya SESSİZCE çıkar (fail çağırmaz: görevi öldürmesin).
    const lock = await send({ action: "BOT_LOCK_CHECKOUT" });
    if (!lock || !lock.ok) return fail("Ödeme kilidi alınamadı (görev yok) — sipariş verilmedi", true);
    if (!lock.acquired) return;

    // Önce gör, sonra çek: panel kurala göre parayı çeker; izin yoksa BASMA
    banner(`Toplam ${task.currency === "GBP" ? "£" : "$"}${total.toFixed(2)} — panelden onay bekleniyor…`);
    const charge = await send({ action: "BOT_CHARGE", totalLocal: total, zipUsed: task.zipUsed || null });
    if (!charge || !charge.ok) return fail(`Panel ücreti çekemedi: ${(charge && charge.error) || "bağlantı hatası"} — sipariş verilmedi`, true);
    if (!charge.allow) {
      banner(`Bot vermedi: ${charge.reason} → Kaptan'a düştü`, "warn");
      return handled(`Kaptan'a düştü: ${charge.reason}`);
    }

    banner(`Adres ✓ Ücret çekildi ✓ — sipariş veriliyor…`);
    // Önce kaydet, sonra tıkla: tıklamadan sonra bir şey olursa sonuç "belirsiz" sayılır
    // Kayıt YAZILAMADIYSA basma: sonuç "belirsiz" işaretlenemezse basılmış sipariş iade+tekrar denenirdi (çift alım)
    const saved = await update({ step: "placing", totalLocal: total });
    if (!saved || !saved.ok) return fail("Görev kaydı yazılamadı — 'Siparişi ver'e basılmadı", true);
    btn.click();
    // Turbo (açılır pencere) ödemede sayfa değişmeyebilir: numara aynı sayfada çıkarsa oku
    await sleep(25000);
    if (!/thankyou|thank-you/i.test(location.pathname + location.search)) {
      const m = pageText().match(/\b\d{3}-\d{7}-\d{7}\b/);
      if (m) await send({ action: "BOT_FINISH_TASK", result: { ok: true, amazonOrderId: m[0] } });
    }
  }

  // ── 4) Teşekkür sayfası: sipariş no ─────────────────────────────────────────
  async function doThankYou() {
    const m = await waitFor(() => pageText().match(/\b\d{3}-\d{7}-\d{7}\b/), 15000);
    if (!m) return fail("Sipariş verildi gibi ama sipariş numarası okunamadı", false);
    banner(`Sipariş verildi ✓ ${m[0]}`);
    await send({ action: "BOT_FINISH_TASK", result: { ok: true, amazonOrderId: m[0] } });
  }

  // ── Yönlendirici ─────────────────────────────────────────────────────────────
  async function run() {
    const res = await send({ action: "BOT_GET_TASK" });
    const task = res && res.task;
    if (!task) return;
    // Sayfa görevin Amazon'una (ülkesine) ait değilse HİÇBİR adım atılmaz
    if (!G.originMatches(location.origin, task)) {
      return fail(`Sayfa (${location.origin}) görevin Amazon'u (${task.domain || "yok"}) değil — sipariş verilmedi`, true);
    }
    if (isCaptcha()) {
      banner("Amazon CAPTCHA gösterdi — bot dokunmaz, insan bakmalı", "error");
      return fail("Amazon CAPTCHA gösterdi (bot çözmez) — VDS'e bağlanıp elle çözün", task.step !== "placing");
    }
    const isThankYou = /thankyou|thank-you/i.test(path);
    if (isThankYou && task.step === "placing") return doThankYou();
    if (task.step === "address" && path.includes("/a/addresses/add")) return doAddress(task);
    if (task.step === "address_submitted" && !path.includes("/a/addresses/add")) {
      await update({ step: "buy" });
      location.href = `${location.origin}/dp/${encodeURIComponent(task.asin)}?th=1&psc=1`;
      return;
    }
    if (task.step === "buy" && /\/dp\/|\/gp\/product\//.test(path)) return doBuy(task);
    if (task.step === "checkout" && /\/gp\/buy\/|\/checkout\/|turbo|spc/i.test(path)) return doCheckout(task);
    if (task.step === "checkout" && /\/dp\//.test(path) && document.getElementById("turbo-checkout-pyo-button")) {
      return doCheckout(task);
    }
  }

  run().catch((err) => fail(String(err && err.message ? err.message : err)));
})();
