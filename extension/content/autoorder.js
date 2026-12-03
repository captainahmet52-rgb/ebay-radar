// Lean Automation — OTO SİPARİŞ içerik betiği (Amazon sayfalarında çalışır).
// Yalnız background'un bu SEKMEYE verdiği görev varsa bir şey yapar; yoksa hiçbir
// şeye dokunmaz. Adımlar:
//   address  → /a/addresses/add: alıcı adresini doldur, varsayılan yap, kaydet
//   buy      → /dp/ASIN: adet 1, "Şimdi Al"
//   checkout → ödeme sayfası: adresi DOĞRULA (ad + posta kodu sayfada mı?);
//              ayarda "son onay otomatik" açıksa ve adres doğruysa "Siparişi ver"
//   thankyou → sipariş numarasını oku → panele bildir
//   takip: order-details → "Track package" → takip no + kargo firması → panele
(() => {
  if (window.__laAutoOrder) return;
  window.__laAutoOrder = true;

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
    let el = document.getElementById("la-autoorder-banner");
    if (!el) {
      el = document.createElement("div");
      el.id = "la-autoorder-banner";
      el.style.cssText =
        "position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:10px 16px;font:600 14px/1.4 system-ui,sans-serif;color:#fff;display:flex;gap:12px;align-items:center;justify-content:space-between;box-shadow:0 2px 12px rgba(0,0,0,.3)";
      const span = document.createElement("span");
      span.id = "la-autoorder-text";
      const btn = document.createElement("button");
      btn.textContent = "İptal";
      btn.style.cssText = "background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:8px;padding:6px 12px;cursor:pointer;font:600 13px system-ui";
      btn.addEventListener("click", () => send({ action: "LA_CANCEL_TASK" }).then(() => el.remove()));
      el.append(span, btn);
      document.documentElement.appendChild(el);
    }
    el.style.background = tone === "error" ? "#b91c1c" : tone === "warn" ? "#b45309" : "#6d28d9";
    document.getElementById("la-autoorder-text").textContent = `Lean Automation — ${text}`;
  }

  const fail = (error) => send({ action: "LA_FINISH_TASK", result: { ok: false, error } });
  const update = (patch) => send({ action: "LA_UPDATE_TASK", patch });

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

  // ── 3) Ödeme sayfası: adres doğrula, istenirse son onay ─────────────────────
  function addressLooksRight(task) {
    const text = norm(pageText());
    const name = norm(task.shipTo.name).slice(0, 12);
    const zip = norm(task.shipTo.zip).slice(0, 5);
    return Boolean(name && zip && text.includes(name) && text.includes(zip));
  }

  async function doCheckout(task, autoPlace) {
    await waitFor(() => /place your order|siparişi ver|jetzt kaufen|bestellung/i.test(pageText()), 20000);
    if (!addressLooksRight(task)) {
      banner(`DİKKAT: teslimat adresi alıcı (${task.shipTo.name}, ${task.shipTo.zip}) değil gibi — adresi değiştir, sonra siparişi ver`, "warn");
      return;
    }
    if (!autoPlace) {
      banner(`Adres doğru ✓ (${task.shipTo.name}). Fiyatı kontrol et ve Amazon'daki 'Siparişi ver' butonuna bas`);
      await update({ step: "placing" });
      return;
    }
    banner("Adres doğru ✓ — sipariş veriliyor…");
    const btn = await waitFor(() =>
      document.querySelector(
        '#submitOrderButtonId input, input[name="placeYourOrder1"], #placeYourOrder input, #bottomSubmitOrderButtonId input, #turbo-checkout-pyo-button'
      )
    );
    if (!btn) return banner("'Siparişi ver' butonu bulunamadı — elle bas", "warn");
    await update({ step: "placing" });
    btn.click();
  }

  // ── 4) Teşekkür sayfası: sipariş no ─────────────────────────────────────────
  async function doThankYou() {
    const m = await waitFor(() => pageText().match(/\b\d{3}-\d{7}-\d{7}\b/), 15000);
    if (!m) return fail("Sipariş verildi ama sipariş numarası okunamadı — panelden kontrol et");
    banner(`Sipariş verildi ✓ ${m[0]}`);
    await send({ action: "LA_FINISH_TASK", result: { ok: true, amazonOrderId: m[0] } });
  }

  // ── Takip ────────────────────────────────────────────────────────────────────
  function guessCarrier(number, text) {
    const m = text.match(/(?:shipped with|delivered by|carrier|zustellung durch|versand mit)[:\s]+([A-Za-z][A-Za-z .]{1,30})/i);
    if (m) return m[1].trim();
    if (/^TBA/i.test(number)) return "Amazon";
    if (/^1Z/i.test(number)) return "UPS";
    if (/^9[2-5]\d{18,24}$/.test(number)) return "USPS";
    if (/^\d{12}$|^\d{15}$/.test(number)) return "FedEx";
    return "USPS";
  }

  function readTracking() {
    const text = pageText();
    const m = text.match(/(?:tracking id|tracking number|sendungsnummer|tracking-id|sendungs-id)[:\s#]*([A-Z0-9-]{8,40})/i);
    if (!m) return null;
    return { trackingNumber: m[1], carrier: guessCarrier(m[1], text) };
  }

  async function doTrackDetails() {
    const direct = readTracking();
    if (direct) return send({ action: "LA_FINISH_TASK", result: { ok: true, ...direct } });
    const link = await waitFor(
      () => document.querySelector('a[href*="ship-track"], a[href*="progress-tracker"], a[href*="track-package"]'),
      10000
    );
    if (!link) return fail("Henüz kargoya verilmemiş");
    await update({ step: "tracker" });
    location.href = link.href;
  }

  async function doTracker() {
    const t = await waitFor(readTracking, 15000);
    if (!t) return fail("Takip numarası sayfada yok (henüz kargoda değil olabilir)");
    await send({ action: "LA_FINISH_TASK", result: { ok: true, ...t } });
  }

  // ── Yönlendirici ─────────────────────────────────────────────────────────────
  async function run() {
    const res = await send({ action: "LA_GET_TASK" });
    const task = res && res.task;
    if (!task) return;

    const isThankYou = /thankyou|thank-you/i.test(path);
    if (task.kind === "order") {
      if (isThankYou) return doThankYou();
      if (task.step === "address" && path.includes("/a/addresses/add")) return doAddress(task);
      if (task.step === "address_submitted" && !path.includes("/a/addresses/add")) {
        await update({ step: "buy" });
        location.href = `${task.base}/dp/${encodeURIComponent(task.asin)}?th=1&psc=1`;
        return;
      }
      if (task.step === "address_submitted" && path.includes("/a/addresses/add")) return; // öneri ekranı
      if (task.step === "buy" && /\/dp\/|\/gp\/product\//.test(path)) return doBuy(task);
      if ((task.step === "checkout" || task.step === "placing") && /\/gp\/buy\/|\/checkout\/|turbo|spc/i.test(path)) {
        if (task.step === "placing") return banner("Sipariş onayı bekleniyor…");
        return doCheckout(task, res.autoPlace);
      }
      return;
    }
    if (task.kind === "track") {
      if (task.step === "details") return doTrackDetails();
      if (task.step === "tracker") return doTracker();
    }
  }

  run().catch((err) => fail(String(err && err.message ? err.message : err)));
})();
