// Lean Automation — arka plan service worker
//  1) Seçili ASIN sayısını rozet olarak gösterir (ASIN Grabber)
//  2) OTO SİPARİŞ: eBay siparişini kullanıcının KENDİ Amazon hesabıyla verir
//     adres ekle (varsayılan yap) → ürün sayfası "Şimdi Al" → ödeme sayfası (adres
//     doğrulama, istenirse son onay) → sipariş no'yu panele bildir.
//  3) TAKİP: verilen siparişlerin Amazon takip numarasını okuyup eBay'e yükletir.
//
// Panel API çağrıları YALNIZ buradan yapılır (content script'ler sayfanın CORS'una
// takılır). Anahtar chrome.storage.local'da durur, hiçbir sayfaya verilmez.

const STORAGE_KEY = "la_selected_asins";
const SETTINGS_KEY = "la_settings";
const TASK_KEY = "la_task"; // aktif görev (tek seferde bir sipariş/takip)
const TRACK_QUEUE_KEY = "la_track_queue";

const DEFAULT_SETTINGS = {
  apiBase: "https://leanautomation.pro",
  token: "",
  autoPlace: false, // son onay ("Place your order") otomatik mi
};

const AMAZON_DOMAINS = {
  US: "https://www.amazon.com",
  UK: "https://www.amazon.co.uk",
  DE: "https://www.amazon.de",
  CA: "https://www.amazon.ca",
  FR: "https://www.amazon.fr",
  IT: "https://www.amazon.it",
  ES: "https://www.amazon.es",
  AU: "https://www.amazon.com.au",
  TR: "https://www.amazon.com.tr",
};

function amazonBase(market) {
  return AMAZON_DOMAINS[market] || AMAZON_DOMAINS.US;
}

// ── ASIN rozeti ────────────────────────────────────────────────────────────────
async function refreshBadge() {
  const d = await chrome.storage.local.get(STORAGE_KEY);
  const n = Array.isArray(d[STORAGE_KEY]) ? d[STORAGE_KEY].length : 0;
  await chrome.action.setBadgeText({ text: n > 0 ? String(n) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#7c3aed" });
}

chrome.runtime.onInstalled.addListener(refreshBadge);
chrome.runtime.onStartup.addListener(refreshBadge);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STORAGE_KEY]) refreshBadge();
});

// ── Ayarlar + panel API ────────────────────────────────────────────────────────
async function getSettings() {
  const d = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(d[SETTINGS_KEY] || {}) };
}

async function api(path, method = "GET", body) {
  const s = await getSettings();
  if (!s.token) throw new Error("Önce eklenti anahtarını gir (Panel → Eklenti)");
  const res = await fetch(`${s.apiBase.replace(/\/$/, "")}${path}`, {
    method,
    headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Panel hatası (${res.status})`);
  return json;
}

// ── Görev yönetimi ─────────────────────────────────────────────────────────────
async function getTask() {
  const d = await chrome.storage.local.get(TASK_KEY);
  return d[TASK_KEY] || null;
}
async function setTask(task) {
  if (task) await chrome.storage.local.set({ [TASK_KEY]: task });
  else await chrome.storage.local.remove(TASK_KEY);
}

async function startOrder(order) {
  const active = await getTask();
  if (active) throw new Error("Önce açık olan sipariş işlemini bitir");
  if (!order?.product?.asin) throw new Error("Ürün ASIN'i yok");
  if (!order.shipTo?.name || !order.shipTo?.line1 || !order.shipTo?.zip) {
    throw new Error("Alıcı adresi eksik — panelde siparişi kontrol et");
  }
  await api(`/api/extension/orders/${order.id}`, "POST", { action: "claim" });
  const base = amazonBase(order.product.amazonMarket);
  const tab = await chrome.tabs.create({ url: `${base}/a/addresses/add?ref=la_autoorder`, active: true });
  await setTask({
    kind: "order",
    step: "address",
    tabId: tab.id,
    orderId: order.id,
    asin: order.product.asin,
    base,
    shipTo: order.shipTo,
    startedAt: Date.now(),
  });
}

async function finishTask(result) {
  const task = await getTask();
  if (!task) return;
  try {
    if (task.kind === "order") {
      if (result.ok) {
        await api(`/api/extension/orders/${task.orderId}`, "POST", { action: "placed", amazonOrderId: result.amazonOrderId });
      } else {
        await api(`/api/extension/orders/${task.orderId}`, "POST", { action: "failed", error: String(result.error || "bilinmeyen hata").slice(0, 300) });
      }
    } else if (task.kind === "track" && result.ok) {
      await api(`/api/extension/orders/${task.orderId}`, "POST", {
        action: "tracking",
        trackingNumber: result.trackingNumber,
        carrier: result.carrier,
      });
    }
  } finally {
    await setTask(null);
    await notify(task, result);
    if (task.kind === "track") {
      if (task.tabId) chrome.tabs.remove(task.tabId).catch(() => {});
      runNextTrack();
    }
  }
}

async function notify(task, result) {
  const d = await chrome.storage.local.get("la_log");
  const log = Array.isArray(d.la_log) ? d.la_log : [];
  const text =
    task.kind === "order"
      ? result.ok
        ? `Sipariş verildi: ${result.amazonOrderId}`
        : `Sipariş verilemedi: ${result.error}`
      : result.ok
        ? `Takip yüklendi: ${result.carrier} ${result.trackingNumber}`
        : `Takip yok: ${result.error}`;
  log.unshift({ at: Date.now(), text });
  await chrome.storage.local.set({ la_log: log.slice(0, 20) });
}

// ── Takip taraması (verilmiş siparişler) ──────────────────────────────────────
async function startTrackingSweep() {
  const { data } = await api("/api/extension/orders");
  const placed = (data || []).filter((o) => o.autoOrderStatus === "placed" && o.amazonOrderId);
  await chrome.storage.local.set({ [TRACK_QUEUE_KEY]: placed.map((o) => ({ orderId: o.id, amazonOrderId: o.amazonOrderId, base: amazonBase(o.product?.amazonMarket) })) });
  await runNextTrack();
  return placed.length;
}

async function runNextTrack() {
  if (await getTask()) return;
  const d = await chrome.storage.local.get(TRACK_QUEUE_KEY);
  const queue = Array.isArray(d[TRACK_QUEUE_KEY]) ? d[TRACK_QUEUE_KEY] : [];
  const next = queue.shift();
  await chrome.storage.local.set({ [TRACK_QUEUE_KEY]: queue });
  if (!next) return;
  const tab = await chrome.tabs.create({
    url: `${next.base}/gp/your-account/order-details?orderID=${encodeURIComponent(next.amazonOrderId)}`,
    active: false,
  });
  await setTask({ kind: "track", step: "details", tabId: tab.id, ...next, startedAt: Date.now() });
}

// Görev sekmesi kapatılırsa görevi düşür (sipariş "başarısız" → admin havuzuna döner)
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const task = await getTask();
  if (task && task.tabId === tabId) {
    await finishTask({ ok: false, error: "Sekme kapatıldı" });
  }
});

// ── Mesajlar (popup + content script) ─────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.action) {
      case "LA_COUNT":
        await refreshBadge();
        return { ok: true };
      case "LA_LIST_ORDERS":
        return { ok: true, ...(await api("/api/extension/orders")) };
      case "LA_START_ORDER":
        await startOrder(msg.order);
        return { ok: true };
      case "LA_TRACK_SWEEP":
        return { ok: true, count: await startTrackingSweep() };
      case "LA_CANCEL_TASK": {
        const t = await getTask();
        if (t) await finishTask({ ok: false, error: "Kullanıcı iptal etti" });
        return { ok: true };
      }
      case "LA_GET_TASK": {
        // Content script yalnız KENDİ sekmesinin görevini görür
        const t = await getTask();
        const mine = t && sender.tab && t.tabId === sender.tab.id;
        const s = await getSettings();
        return { ok: true, task: mine ? t : null, autoPlace: s.autoPlace };
      }
      case "LA_UPDATE_TASK": {
        const t = await getTask();
        if (t && sender.tab && t.tabId === sender.tab.id) await setTask({ ...t, ...msg.patch });
        return { ok: true };
      }
      case "LA_FINISH_TASK": {
        const t = await getTask();
        if (t && sender.tab && t.tabId === sender.tab.id) await finishTask(msg.result);
        return { ok: true };
      }
      default:
        return { ok: false, error: "bilinmeyen işlem" };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true; // async yanıt
});
