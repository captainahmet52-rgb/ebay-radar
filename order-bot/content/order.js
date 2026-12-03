// Lean Automation SİPARİŞ BOTU — içerik betiği (amazon.com sayfalarında çalışır).
// Yalnız background'un bu SEKMEYE verdiği görev varsa bir şey yapar. Adımlar:
//   address  → /a/addresses/add: alıcı adresini doldur, varsayılan yap, kaydet
//   buy      → /dp/ASIN: adet 1, "Şimdi Al"
//   checkout → ödeme sayfası: adres alıcı mı (ad + posta kodu)? toplam sınırın altında mı?
//              ikisi de tamamsa "Siparişi ver" (bot her zaman kendisi onaylar)
//   thankyou → sipariş numarasını oku → panele bildir
// Müşteri eklentisindeki autoorder.js'ten türetildi; fark: fiyat sınırı + kesin/belirsiz hata.
(() => {
  if (window.__laOrderBot) return;
  window.__laOrderBot = true;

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
  const update = (patch) => send({ action: "BOT_UPDATE_TASK", patch });

  // ── 1) Adres ─────────────────────────────────────────────────────────────────
  async function doAddress(task) {
    const s = task.shipTo;
    banner(`Alıcı adresi ekleniyor: ${s.name}, ${s.city}`);
    const name = await waitFor(() => document.getElementById("address-ui-widgets-enterAddressFullName"));
    if (!name) return fail("Amazon adres formu açılmadı (giriş yapılmış mı?)");

    const country = document.getElementById("address-ui-widgets-countryCode-dropdown-nativeId");
    if (country && s.country) {
      selectOption(country, s.country);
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

  // ── 2) Ürün sayfası: Şimdi Al ───────────────────────────────────────────────
  async function doBuy(task) {
    banner("Ürün sayfası — 'Şimdi Al' tıklanıyor");
    const qty = document.getElementById("quantity");
    if (qty) selectOption(qty, "1");
    const buy = await waitFor(() => document.getElementById("buy-now-button"));
    if (!buy) return fail("'Şimdi Al' butonu yok — ürün stokta değil ya da satıcı seçimi gerekiyor");
    await update({ step: "checkout" });
    buy.click();
  }

  // ── 3) Ödeme sayfası: adres + toplam kontrolü, sonra sipariş ────────────────
  function addressLooksRight(task) {
    const text = norm(pageText());
    const name = norm(task.shipTo.name).slice(0, 12);
    const zip = norm(task.shipTo.zip).slice(0, 5);
    return Boolean(name && zip && text.includes(name) && text.includes(zip));
  }

  /** Ödeme sayfasındaki sipariş toplamı (USD). Okunamazsa null — o zaman sipariş VERİLMEZ. */
  function readOrderTotal() {
    const money = (t) => {
      const m = String(t || "").match(/\$\s?([\d,]+\.\d{2})/);
      return m ? Number(m[1].replace(/,/g, "")) : null;
    };
    const el = document.querySelector(
      "#subtotals-marketplace-table .grand-total-price, .grand-total-price, #turbo-checkout-panel-container .grand-total-price"
    );
    const fromEl = el ? money(el.textContent) : null;
    if (fromEl) return fromEl;
    const m = pageText().match(/order total[:\s]*\$\s?([\d,]+\.\d{2})/i);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  }

  async function doCheckout(task) {
    await waitFor(() => /place your order/i.test(pageText()), 20000);
    if (!addressLooksRight(task)) {
      return fail(`Teslimat adresi alıcı değil (${task.shipTo.name}, ${task.shipTo.zip}) — sipariş verilmedi`, true);
    }
    const total = await waitFor(readOrderTotal, 10000);
    if (!total) return fail("Ödeme sayfasında toplam okunamadı — sipariş verilmedi", true);
    if (total > task.maxAmazonTotalUsd) {
      return fail(
        `Amazon toplamı $${total.toFixed(2)} > sınır $${task.maxAmazonTotalUsd.toFixed(2)} (fiyat yükselmiş) — sipariş verilmedi`,
        true
      );
    }
    const btn = await waitFor(() =>
      document.querySelector(
        '#submitOrderButtonId input, input[name="placeYourOrder1"], #placeYourOrder input, #bottomSubmitOrderButtonId input, #turbo-checkout-pyo-button'
      )
    );
    if (!btn) return fail("'Siparişi ver' butonu bulunamadı", true);
    banner(`Adres ✓ Toplam $${total.toFixed(2)} ✓ — sipariş veriliyor…`);
    // Önce kaydet, sonra tıkla: tıklamadan sonra bir şey olursa sonuç "belirsiz" sayılır
    await update({ step: "placing", totalUsd: total });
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
    const isThankYou = /thankyou|thank-you/i.test(path);
    if (isThankYou && task.step === "placing") return doThankYou();
    if (task.step === "address" && path.includes("/a/addresses/add")) return doAddress(task);
    if (task.step === "address_submitted" && !path.includes("/a/addresses/add")) {
      await update({ step: "buy" });
      location.href = `https://www.amazon.com/dp/${encodeURIComponent(task.asin)}?th=1&psc=1`;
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
