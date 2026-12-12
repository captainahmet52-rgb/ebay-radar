// Popup: mod seçimi, Veri Gönderici ve Stok Kontrol modu kontrolleri
(() => {
  const $ = (id) => document.getElementById(id);
  const store = chrome.storage.local;
  const PKEYS = ["mode", "serverKeyMode", "running", "pPhase", "pQueue", "pCurrent", "pBuffer", "pResumeAt", "pStats", "pLast", "lastLog", "serverUrl",
    "verifyHold", "pauseMsg", "userSet", "paceSettings", "agentMarket", ...P_SETTING_KEYS];
  const clock = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  const isProductish = (m) => m === "product" || m === "stock";   // iki mod aynı ürün sayfası akışını kullanır
  const MODE_HINTS = {
    product: "Sunucudan ASIN alır, her ürünün sayfasını açıp bilgileri gönderir.",
    stock: "Sunucudan stok kontrol edilecek ürünleri alır, Amazon sayfasını açıp fiyat ve stok durumunu gönderir.",
    collector: "Sunucudan kelime alır, Amazon'da arayıp ASIN listesini gönderir."
  };

  function applyModeUI(mode, keyMode) {
    const p = isProductish(mode);
    document.body.classList.toggle("m-product", p);
    document.body.classList.toggle("m-collector", !p);
    $("modeCollector").classList.toggle("active", !p);
    $("modeProduct").classList.toggle("active", mode === "product");
    $("modeStock").classList.toggle("active", mode === "stock");
    $("pTitle").textContent = $("pTitle2").textContent = MODE_NAMES[mode] || MODE_NAMES.product;
    $("reset").textContent = p ? "Partiyi bırak" : "Turu sıfırla";
    const warn = keyMode && keyMode !== mode ? ` — Dikkat: sunucudaki anahtar "${MODE_NAMES[keyMode] || keyMode}" modunda.` : "";
    $("mode").textContent = (MODE_HINTS[mode] || MODE_HINTS.collector) + warn;
  }

  window.setMode = async (mode) => {
    const { mode: cur } = await store.get("mode");
    if (cur !== mode) await store.set({ mode, running: false }); // mod değişince çalışmayı durdur
    const { serverKeyMode } = await store.get("serverKeyMode");
    applyModeUI(mode, serverKeyMode);
  };
  $("modeCollector").addEventListener("click", () => window.setMode("collector"));
  $("modeProduct").addEventListener("click", () => window.setMode("product"));
  $("modeStock").addEventListener("click", () => window.setMode("stock"));

  function pSettings() {
    const out = {};
    for (const k of P_SETTING_KEYS) {
      const v = Number($(k).value);
      out[k] = $(k).value !== "" && isFinite(v) ? Math.max(0, v) : P_DEFAULTS[k];
    }
    for (const k of ["pBreakEvery", "pBatchSize", "pSendSize"]) out[k] = Math.max(1, Math.round(out[k]));
    for (const [a, b] of [["pOpenMin", "pOpenMax"], ["pReadMin", "pReadMax"], ["pBreakMin", "pBreakMax"], ["pBatchRestMin", "pBatchRestMax"]]) {
      if (out[a] > out[b]) [out[a], out[b]] = [out[b], out[a]];
    }
    return out;
  }
  for (const k of P_SETTING_KEYS) $(k).addEventListener("change", async () => { await trackUserSet(k, $(k)); store.set(pSettings()); });

  function render(s) {
    const mode = s.mode || "collector";
    applyModeUI(mode, s.serverKeyMode);
    if (!isProductish(mode)) return;
    syncSettingInputs(s, P_SETTING_KEYS, P_DEFAULTS);

    const left = s.pResumeAt ? s.pResumeAt - Date.now() : 0;
    const q = s.pQueue || [];
    let text;
    if (!s.running) text = q.length ? `Durduruldu. Partide ${q.length} ASIN kaldı; Başlat'a basınca devam eder.` : "Hazır. Amazon sekmesini açıp Başlat'a bas.";
    else if (s.verifyHold) text = HOLD_MESSAGE;
    else if (s.pauseMsg) text = s.pauseMsg;
    else text = {
      fetch: mode === "stock" ? "Sunucudan stok kontrol partisi isteniyor…" : "Sunucudan ASIN partisi isteniyor…",
      open: q.length ? `Sıradaki ürün ${q[0].asin} — ${clock(left)} (partide ${q.length} kaldı)` : "Parti bitiyor…",
      read: `${(s.pCurrent && s.pCurrent.asin) || ""} okunuyor…`,
      rest: `Parti bitti, mola: ${clock(left)}`,
      empty: `Kuyruk boş, tekrar sorulmasına ${clock(left)}`
    }[s.pPhase] || "Çalışıyor";
    $("status").textContent = text;
    $("round").textContent = "";
    $("log").textContent = s.lastLog ? "Son adım: " + s.lastLog : "";

    const st = s.pStats || {};
    const pending = (s.pBuffer || []).length;
    $("pStats").textContent = `Okunan: ${st.read || 0} · Gönderilen: ${st.sent || 0} · Sayfası açılmayan: ${st.notFound || 0} · ` +
      `Gönderilmeyi bekleyen: ${pending}` + (st.sendErrors ? ` · Gönderim hatası: ${st.sendErrors}` : "");
    $("pFlush").style.display = pending ? "" : "none";

    const L = s.pLast;
    $("pLast").textContent = !L ? "Henüz ürün okunmadı." : !L.page_ok ? `${L.asin}: sayfa açılmadı` :
      `ASIN:      ${L.asin}\nSatan:     ${L.sold_by || "-"}\nGönderen:  ${L.ships_from || "-"}\nFiyat:     ${L.price ?? "-"}\n` +
      `Stokta:    ${L.in_stock ? "evet" : "hayır"}\nMarka:     ${L.brand || "-"}${L.brand_source ? " (" + L.brand_source + ")" : ""}\nVaryasyon: ${L.variations || 0} ASIN`;
  }

  async function refresh() { render(await store.get(PKEYS)); }

  async function load() {
    const s = await store.get(PKEYS);
    for (const k of P_SETTING_KEYS) $(k).value = effectiveSetting(s, k, P_DEFAULTS);
    render(s);
  }

  async function getAmazonTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab && /amazon\./.test(tab.url || "") ? tab : null;
  }

  $("start").addEventListener("click", async () => {
    const s = await store.get(["mode", "serverUrl", "pPhase"]);
    if (!isProductish(s.mode)) return;
    if (!(s.serverUrl || "").trim()) { $("status").textContent = `${MODE_NAMES[s.mode]} modu için sunucu adresi ve anahtar gerekli.`; return; }
    const tab = await getAmazonTab();
    if (!tab) { $("status").textContent = "Önce bir Amazon sayfası aç, sonra Başlat'a bas."; return; }
    await store.set({ running: true, pPhase: s.pPhase || "fetch", wdLastBeat: Date.now(), wdReloads: 0, pauseMsg: null, ...pSettings() });
    chrome.runtime.sendMessage({ type: "PING_SERVER" }).catch(() => {}); // sunucuya hemen "çalışıyorum" de
    try {
      try { const r = await chrome.tabs.sendMessage(tab.id, { type: "PING" }); if (!r || !r.ok) throw 0; }
      catch (e) { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["lean-shared.js", "product-map.js", "content.js", "product.js"] }); await new Promise(r => setTimeout(r, 300)); }
      await chrome.tabs.sendMessage(tab.id, { type: "START" });
    } catch (e) {
      $("status").textContent = "Sayfaya bağlanılamadı: " + e.message + " — Amazon sekmesini yenileyip tekrar dene.";
    }
  });

  $("reset").addEventListener("click", async () => {
    if (!isProductish((await store.get("mode")).mode)) return;
    const { pQueue = [] } = await store.get("pQueue");
    if (!confirm(`Partide kalan ${pQueue.length} ASIN bırakılsın mı? (Sunucu bunları kiralama süresi dolunca tekrar dağıtır.) Okunmuş ama gönderilmemiş ürünler silinmez.`)) return;
    await store.set({ running: false, pQueue: [], pCurrent: null, pPhase: "fetch", pResumeAt: null });
  });

  $("pFlush").addEventListener("click", async () => {
    let { pBuffer = [], pStats = {}, pSendSize } = await store.get(["pBuffer", "pStats", "pSendSize"]);
    const size = Math.max(1, Number(pSendSize) || 10);
    while (pBuffer.length) {
      const chunk = pBuffer.slice(0, size);
      const r = await chrome.runtime.sendMessage({ type: "PRODUCT_RESULTS", items: chunk });
      if (!r || !r.ok) { $("status").textContent = "Gönderilemedi: " + (r ? r.error : "yanıt yok"); break; }
      pBuffer = pBuffer.slice(chunk.length);
      pStats.sent = (pStats.sent || 0) + chunk.length;
      await store.set({ pBuffer, pStats });
    }
    if (!pBuffer.length) $("status").textContent = "Bekleyen tüm ürünler gönderildi.";
  });

  // Donma koruması ayarları (iki modda ortak)
  async function wdRender() {
    const w = await store.get(["wdEnabled", "wdMinutes", "wdTotal", "wdLastMsg"]);
    if (document.activeElement !== $("wdMinutes")) $("wdMinutes").value = w.wdMinutes ?? 3;
    $("wdEnabled").checked = w.wdEnabled !== false;
    $("wdInfo").textContent = w.wdTotal ? `Bugüne kadar ${w.wdTotal} kez otomatik yenilendi. Son: ${w.wdLastMsg || "-"}` :
      "Sayfa yaklaşık 30 sn'de bir kontrol edilir. Yanıt vermezse önce yenilenir, düzelmezse Amazon ana sayfası açılıp kalınan yerden devam edilir.";
  }
  $("wdEnabled").addEventListener("change", () => store.set({ wdEnabled: $("wdEnabled").checked }));
  $("wdMinutes").addEventListener("change", () => {
    const v = Math.min(30, Math.max(1, Number($("wdMinutes").value) || 3));
    $("wdMinutes").value = v; store.set({ wdMinutes: v });
  });
  setInterval(wdRender, 2000); wdRender();

  chrome.storage.onChanged.addListener(refresh);
  setInterval(refresh, 1000);
  load();
})();
