// Lean Automation — popup
//  ASIN sekmesi: seçili ASIN'leri gösterir + kopyala/temizle
//  Kendin Gönder: eBay siparişleri → "Siparişi ver" (kendi Amazon hesabın) + takip çekme
//  ("Siparişi Lean göndersin" açıksa düğme kilitli: 🔒 Lean gönderecek) + kayıp sipariş avı
//  Ayarlar: eklenti anahtarı, panel adresi, son onayı otomatik ver
// Güvenli render: panelden/depodan gelen her metin textContent ile basılır (innerHTML yok).
const STORAGE_KEY = "la_selected_asins";
const SETTINGS_KEY = "la_settings";
const $ = (id) => document.getElementById(id);

function setMsg(t, ok = true) {
  const el = $("msg");
  el.textContent = t;
  el.style.color = ok ? "#10b981" : "#f87171";
  if (t) setTimeout(() => (el.textContent = ""), 3500);
}

const bg = (msg) =>
  new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: "Yanıt yok" })));

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ── Sekmeler ──────────────────────────────────────────────────────────────────
document.querySelectorAll(".tab").forEach((btn) =>
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
    for (const name of ["asin", "orders", "settings"]) {
      $(`tab-${name}`).classList.toggle("hidden", btn.dataset.tab !== name);
    }
    if (btn.dataset.tab === "orders") loadOrders();
  })
);

// ── ASIN ──────────────────────────────────────────────────────────────────────
function render(list) {
  $("count").textContent = String(list.length);
  const box = $("list");
  box.textContent = "";
  if (list.length === 0) {
    box.appendChild(el("p", "empty", "Amazon'da ürün seçin…"));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const a of list) frag.appendChild(el("div", "item", a));
  box.appendChild(frag);
}

async function load() {
  const d = await chrome.storage.local.get(STORAGE_KEY);
  render(Array.isArray(d[STORAGE_KEY]) ? d[STORAGE_KEY] : []);
}

$("copy").addEventListener("click", async () => {
  const d = await chrome.storage.local.get(STORAGE_KEY);
  const list = Array.isArray(d[STORAGE_KEY]) ? d[STORAGE_KEY] : [];
  if (!list.length) { setMsg("Liste boş", false); return; }
  await navigator.clipboard.writeText(list.join("\n"));
  setMsg(`${list.length} ASIN kopyalandı`);
});

$("clear").addEventListener("click", async () => {
  await chrome.storage.local.set({ [STORAGE_KEY]: [] });
  await load();
  setMsg("Liste temizlendi");
});

chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && c[STORAGE_KEY]) render(c[STORAGE_KEY].newValue || []);
  if (area === "local" && c.la_log) renderLog(c.la_log.newValue || []);
});

// ── Kendin Gönder ─────────────────────────────────────────────────────────────
const STATUS_TEXT = {
  placing: "Veriliyor…",
  placed: "Verildi — takip bekleniyor",
  failed: "Olmadı — tekrar dene",
  no_balance: "Bot bekliyor: bakiye yetersiz",
  no_price: "Bot veremedi: fiyat bilinmiyor",
};

function renderOrders(orders, locked = false) {
  $("lockNote").classList.toggle("hidden", !locked);
  const box = $("orders");
  box.textContent = "";
  if (!orders.length) {
    box.appendChild(el("p", "empty", "Bekleyen sipariş yok 🎉"));
    return;
  }
  for (const o of orders) {
    const card = el("div", "order");
    card.appendChild(el("p", "o-title", o.product?.title || o.product?.asin || "Ürün"));
    const variant = o.variant ? Object.values(o.variant).join(" / ") : "";
    card.appendChild(el("p", "o-meta", `${o.product?.asin || ""}${variant ? " · " + variant : ""} · Adet ${o.quantity} · eBay $${(o.soldPrice ?? 0).toFixed(2)}`));
    const s = o.shipTo || {};
    card.appendChild(el("p", "o-addr", `${s.name || "?"} — ${s.city || ""} ${s.state || ""} ${s.zip || ""} ${s.country || ""}`));
    if (o.autoOrderStatus) {
      card.appendChild(el("p", `o-status ${o.autoOrderStatus}`, `${STATUS_TEXT[o.autoOrderStatus] || o.autoOrderStatus}${o.amazonOrderId ? " · " + o.amazonOrderId : ""}${o.autoOrderError ? " · " + o.autoOrderError : ""}`));
    }
    if (locked) {
      card.appendChild(el("p", "o-lock", "🔒 Lean gönderecek"));
    } else if (!o.autoOrderStatus || ["failed", "no_balance", "no_price"].includes(o.autoOrderStatus)) {
      const btn = el("button", "btn primary small", "Siparişi ver");
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await bg({ action: "LA_START_ORDER", order: o });
        if (r.ok) {
          setMsg("Amazon sekmesi açıldı — işlemi izle");
          window.close();
        } else {
          setMsg(r.error || "Başlatılamadı", false);
          btn.disabled = false;
        }
      });
      card.appendChild(btn);
    }
    box.appendChild(card);
  }
}

function renderLog(log) {
  const box = $("log");
  box.textContent = "";
  for (const l of (log || []).slice(0, 5)) {
    box.appendChild(el("p", "log-line", `${new Date(l.at).toLocaleTimeString()} — ${l.text}`));
  }
}

async function loadOrders() {
  $("orders").textContent = "";
  $("orders").appendChild(el("p", "empty", "Yükleniyor…"));
  const r = await bg({ action: "LA_LIST_ORDERS" });
  if (!r.ok) {
    $("orders").textContent = "";
    $("orders").appendChild(el("p", "empty", r.error || "Siparişler alınamadı"));
    return;
  }
  renderOrders(r.data || [], Boolean(r.botAutoOrder));
  const d = await chrome.storage.local.get("la_log");
  renderLog(d.la_log || []);
  loadScanState();
  loadHuntState();
}

$("refresh").addEventListener("click", loadOrders);
// ── Amazon taraması durumu ──────────────────────────────────────────────────
function timeText(ms) {
  return new Date(ms).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
}

async function loadScanState() {
  const r = await bg({ action: "LA_SCAN_STATE" });
  const box = $("scanState");
  if (!r.ok) { box.textContent = ""; return; }
  if (r.running) { box.textContent = `Tarama sürüyor: ${r.step || "…"}`; return; }
  const parts = [];
  const last = r.last;
  if (last?.error) parts.push(`Son tarama hata: ${last.error}`);
  else if (last?.at) parts.push(`Son tarama ${timeText(Date.parse(last.at))}: ${last.scanned} okundu, ${last.matched} eşleşti, ${last.trackingSent} takip yüklendi${last.photosSaved ? `, ${last.photosSaved} teslim fotoğrafı` : ""}`);
  if (r.nextAt) parts.push(`Sonraki: ${timeText(r.nextAt)}`);
  box.textContent = parts.join(" · ");
}

$("track").addEventListener("click", async () => {
  const btn = $("track");
  btn.disabled = true;
  $("scanState").textContent = "Tarama sürüyor… (sekmeler kendiliğinden açılıp kapanacak)";
  const r = await bg({ action: "LA_TRACK_SWEEP" });
  btn.disabled = false;
  if (r.ok) setMsg(`${r.scanned} sipariş okundu · ${r.trackingSent} takip yüklendi`);
  else setMsg(r.error || "Tarama başlatılamadı", false);
  await loadScanState();
  await loadOrders();
});

// ── Kayıp sipariş avı ───────────────────────────────────────────────────────
async function loadHuntState() {
  const r = await bg({ action: "LA_HUNT_STATE" });
  const box = $("huntState");
  if (!r.ok) { box.textContent = ""; return; }
  if (r.running) { box.textContent = "Kayıp sipariş aranıyor…"; return; }
  const parts = [];
  const last = r.last;
  if (last?.error) parts.push(`Son arama: ${last.error}`);
  else if (last?.at) parts.push(`Son kayıp araması ${timeText(Date.parse(last.at))}: ${last.searched} arandı, ${last.found} takip bulundu${last.missing ? `, ${last.missing} KAYIP` : ""}`);
  if (r.nextAt) parts.push(`Sonraki: ${timeText(r.nextAt)}`);
  box.textContent = parts.join(" · ");
}

$("hunt").addEventListener("click", async () => {
  const btn = $("hunt");
  btn.disabled = true;
  $("huntState").textContent = "Kayıp sipariş aranıyor… (sekmeler kendiliğinden açılıp kapanacak)";
  const r = await bg({ action: "LA_HUNT_NOW" });
  btn.disabled = false;
  if (r.ok) setMsg(`${r.searched} sipariş arandı · ${r.found} takip bulundu${r.missing ? ` · ${r.missing} kayıp!` : ""}`, !r.missing);
  else setMsg(r.error || "Arama başlatılamadı", false);
  await loadHuntState();
});

// ── Ayarlar ───────────────────────────────────────────────────────────────────
async function loadSettings() {
  const d = await chrome.storage.local.get(SETTINGS_KEY);
  const s = d[SETTINGS_KEY] || {};
  $("token").value = s.token || "";
  $("apiBase").value = s.apiBase || "https://leanautomation.pro";
  $("deviceName").value = s.deviceName || "";
  $("autoPlace").checked = Boolean(s.autoPlace);
  $("autoStart").checked = Boolean(s.autoStart);
}

$("save").addEventListener("click", async () => {
  const token = $("token").value.trim();
  const apiBase = $("apiBase").value.trim() || "https://leanautomation.pro";
  if (token && !/^lean_ext_[A-Za-z0-9_-]{20,}$/.test(token)) { setMsg("Anahtar biçimi hatalı", false); return; }
  if (!/^https:\/\//.test(apiBase) && !/^http:\/\/localhost/.test(apiBase)) { setMsg("Panel adresi https olmalı", false); return; }
  await chrome.storage.local.set({ [SETTINGS_KEY]: { token, apiBase, deviceName: $("deviceName").value.trim().slice(0, 60), autoPlace: $("autoPlace").checked, autoStart: $("autoStart").checked } });
  setMsg("Kaydedildi");
});

load();
loadSettings();
