// Lean Automation — İLAN TAKİP (yalnız admin, VDS'te 7/24 açık Chrome'da çalışır)
//
// Ne yapar:
//  1) 30 dk'da bir panelden sitedeki herkesin yayındaki eBay ilanlarını çeker (admin anahtarıyla).
//  2) Dakikada birkaç ilana SIRAYLA girer (arka planda sekme açar, okur, kapatır):
//     yayında mı / kalkmış mı / eBay kaldırmış mı, kaç izleyen ve kaç satış var.
//  3) Kalkan ilanı hemen, ilgi görmeyenleri günlük raporla Telegram'dan bildirir.
//
// KURAL: her ilana en fazla 24 saatte bir girilir. Bu bir kontrol aracıdır; ilanlara
// sahte ziyaret yazmak için kullanılmaz (aralık kısaltılamaz).

const RECHECK_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const SYNC_MS = 30 * 60 * 1000; // yeni yüklenen ilanlar en geç 30 dk içinde listeye girer
const BLOCK_PAUSE_MS = 30 * 60 * 1000;
const TAB_TIMEOUT_MS = 40_000;
const MAX_PER_MINUTE = 4;
const REPORT_HOUR = 9;

const SETTINGS_KEY = "settings";
const META_KEY = "meta";
const DEFAULTS = { apiBase: "https://leanautomation.pro", token: "", enabled: false, perMinute: 3, tgToken: "", tgChat: "", lowDays: 14 };

const SITE_HOST = {
  EBAY_US: "www.ebay.com",
  EBAY_GB: "www.ebay.co.uk",
  EBAY_UK: "www.ebay.co.uk",
  EBAY_DE: "www.ebay.de",
  EBAY_AU: "www.ebay.com.au",
  EBAY_CA: "www.ebay.ca",
};

let busy = false;

// ── Ayarlar / durum ─────────────────────────────────────────────────────────────
async function getSettings() {
  const d = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULTS, ...(d[SETTINGS_KEY] || {}) };
}
async function getMeta() {
  const d = await chrome.storage.local.get(META_KEY);
  return d[META_KEY] || {};
}
async function patchMeta(patch) {
  const meta = await getMeta();
  const next = { ...meta, ...patch };
  await chrome.storage.local.set({ [META_KEY]: next });
  return next;
}
function today() {
  return new Date().toISOString().slice(0, 10);
}

// ── IndexedDB: ilan listesi + her ilanın son durumu ───────────────────────────
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("ilanTakip", 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore("listings", { keyPath: "itemId" });
      store.createIndex("checkedAt", "checkedAt");
      store.createIndex("status", "status");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function withStore(mode, fn) {
  const db = await openDb();
  try {
    const tx = db.transaction("listings", mode);
    const out = await fn(tx.objectStore("listings"));
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
    return out;
  } finally {
    db.close();
  }
}

// ── Panelden ilan listesini çek ──────────────────────────────────────────────────
async function api(path) {
  const s = await getSettings();
  const res = await fetch(`${s.apiBase.replace(/\/$/, "")}${path}`, { headers: { Authorization: `Bearer ${s.token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

async function syncList() {
  const stamp = Date.now();
  let cursor = null;
  let total = 0;
  for (let page = 0; page < 500; page++) {
    const { items, nextCursor } = await api(`/api/admin/listing-watch?take=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    await withStore("readwrite", async (store) => {
      for (const it of items || []) {
        if (!it.itemId) continue;
        const prev = await reqP(store.get(it.itemId));
        store.put({
          status: "new", watchers: null, sold: null, checkedAt: 0, alerted: false,
          ...(prev || {}),
          itemId: it.itemId, site: it.site, title: it.title, store: it.store, owner: it.owner,
          listedAt: Date.parse(it.listedAt) || 0, seen: stamp,
        });
        total++;
      }
    });
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  // Artık panelde yayında olmayanları listeden çıkar
  await withStore("readwrite", (store) => new Promise((resolve, reject) => {
    const c = store.openCursor();
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return resolve();
      if ((cur.value.seen || 0) < stamp) cur.delete();
      cur.continue();
    };
    c.onerror = () => reject(c.error);
  }));
  await patchMeta({ lastSyncAt: Date.now(), total, lastError: null });
  return total;
}

/** Sıradaki ilan: en uzun süredir bakılmamış ve 24 saati dolmuş olan. */
async function nextDue() {
  return withStore("readonly", (store) => new Promise((resolve, reject) => {
    const c = store.index("checkedAt").openCursor(IDBKeyRange.upperBound(Date.now() - RECHECK_MS));
    c.onsuccess = () => resolve(c.result ? c.result.value : null);
    c.onerror = () => reject(c.error);
  }));
}

// ── İlan sayfasını oku (enjekte edilir, kendi içinde tam) ────────────────────────
function readListingInPage() {
  const text = (document.body && document.body.innerText) || "";
  const num = (re) => {
    const m = text.match(re);
    return m ? Number(m[1].replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".")) || 0 : null;
  };
  if (/splashui|captcha/i.test(location.href) || /Pardon Our Interruption|Checking your browser/i.test(text)) {
    return { blocked: true };
  }
  let status = "live";
  if (!/\/itm\//.test(location.href)) status = "ended";
  else if (/eBay removed this listing|This listing was removed|listing has been removed|Dieses Angebot wurde entfernt/i.test(text)) status = "removed";
  else if (/This listing (?:was|has) ended|listing has ended|no longer available|The item you selected is unavailable|Dieses Angebot wurde (?:vom Verkäufer )?beendet|Angebot ist beendet|nicht mehr verfügbar/i.test(text)) status = "ended";
  else if (/\bout of stock\b|Nicht vorrätig|ausverkauft/i.test(text)) status = "oos";
  return {
    status,
    watchers: num(/(\d[\d.,]*)\s*(?:watchers|people are watching|watching|watched in the last 24 hours|Beobachter)/i),
    sold: num(/(\d[\d.,]*)\s+(?:sold|verkauft)\b/i),
  };
}

function waitForTabLoad(tabId) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { chrome.tabs.onUpdated.removeListener(listener); reject(new Error("Sayfa zamanında yüklenmedi")); }, TAB_TIMEOUT_MS);
    const listener = (id, info) => {
      if (id !== tabId || info.status !== "complete") return;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      setTimeout(resolve, 2000);
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function readListing(item) {
  const host = SITE_HOST[item.site] || SITE_HOST.EBAY_US;
  const tab = await chrome.tabs.create({ url: `https://${host}/itm/${item.itemId}`, active: false });
  try {
    await waitForTabLoad(tab.id);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readListingInPage });
    return res && res.result;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// ── Bildirim ─────────────────────────────────────────────────────────────────────
async function telegram(text) {
  const s = await getSettings();
  if (!s.tgToken || !s.tgChat) return false;
  const res = await fetch(`https://api.telegram.org/bot${s.tgToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: s.tgChat, text: text.slice(0, 4000), disable_web_page_preview: true }),
  });
  return res.ok;
}
async function alertAll(title, text) {
  chrome.notifications.create("", { type: "basic", iconUrl: "icons/icon48.png", title, message: text.slice(0, 250) });
  await telegram(`${title}\n${text}`).catch(() => false);
}
function itemLink(item) {
  return `https://${SITE_HOST[item.site] || SITE_HOST.EBAY_US}/itm/${item.itemId}`;
}

// ── Bir ilanı kontrol et ─────────────────────────────────────────────────────────
async function checkOne(item) {
  await patchMeta({ current: { itemId: item.itemId, title: item.title, at: Date.now() } });
  let read;
  try {
    read = await readListing(item);
  } catch (err) {
    await withStore("readwrite", async (store) => {
      store.put({ ...item, status: item.status === "new" ? "error" : item.status, checkedAt: Date.now() - RECHECK_MS + RETRY_MS, lastError: String(err.message || err).slice(0, 120) });
    });
    return "error";
  }
  if (!read) return "error";
  if (read.blocked) {
    const meta = await getMeta();
    await patchMeta({ blockedUntil: Date.now() + BLOCK_PAUSE_MS });
    if (!meta.blockedWarnedDay || meta.blockedWarnedDay !== today()) {
      await patchMeta({ blockedWarnedDay: today() });
      await alertAll("⏸ İlan Takip durakladı", "eBay doğrulama sayfası çıktı. 30 dk bekleyip kendiliğinden devam edecek.");
    }
    return "blocked";
  }

  const gone = read.status === "ended" || read.status === "removed";
  const wasGone = item.status === "ended" || item.status === "removed";
  const shouldAlert = gone && !item.alerted;
  await withStore("readwrite", async (store) => {
    store.put({
      ...item,
      status: read.status,
      watchers: read.watchers,
      sold: read.sold,
      checkedAt: Date.now(),
      alerted: gone ? item.alerted || shouldAlert : false,
      lastError: null,
    });
  });
  if (shouldAlert && !wasGone) {
    await alertAll(
      read.status === "removed" ? "🚫 eBay ilanı KALDIRDI" : "❌ İlan yayından kalktı",
      `${item.title}\nMağaza: ${item.store} · ${item.owner}\n${itemLink(item)}`
    );
  }
  const meta = await getMeta();
  const day = today();
  await patchMeta({
    day,
    checkedToday: (meta.day === day ? meta.checkedToday || 0 : 0) + 1,
    goneToday: (meta.day === day ? meta.goneToday || 0 : 0) + (shouldAlert ? 1 : 0),
  });
  return read.status;
}

// ── Günlük rapor (09:00'dan sonra günde bir) ──────────────────────────────────────
async function dailyReport() {
  const s = await getSettings();
  const lowBefore = Date.now() - s.lowDays * 24 * 60 * 60 * 1000;
  const counts = { live: 0, oos: 0, ended: 0, removed: 0, new: 0, error: 0 };
  const low = [];
  await withStore("readonly", (store) => new Promise((resolve, reject) => {
    const c = store.openCursor();
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return resolve();
      const v = cur.value;
      counts[v.status] = (counts[v.status] || 0) + 1;
      if (v.status === "live" && v.listedAt && v.listedAt < lowBefore && !v.watchers && !v.sold) low.push(v);
      cur.continue();
    };
    c.onerror = () => reject(c.error);
  }));
  low.sort((a, b) => a.listedAt - b.listedAt);
  const lines = [
    "📊 İlan Takip — günlük rapor",
    `Yayında: ${counts.live} · Stok yok: ${counts.oos} · Kalkmış: ${counts.ended} · eBay kaldırmış: ${counts.removed}`,
    `Henüz bakılmamış: ${counts.new} · Açılamayan: ${counts.error}`,
    `İlgi görmeyen (${s.lowDays}+ gündür 0 izleyen, 0 satış): ${low.length}`,
    ...low.slice(0, 10).map((v) => `• ${v.title} (${v.store}) ${itemLink(v)}`),
  ];
  await telegram(lines.join("\n"));
}

// ── Zamanlayıcı ──────────────────────────────────────────────────────────────────
async function tick(force = false) {
  if (busy) return { ok: false, error: "Zaten çalışıyor" };
  const s = await getSettings();
  if (!s.token) return { ok: false, error: "Admin anahtarı girilmemiş" };
  if (!s.enabled && !force) return { ok: false, error: "Kapalı" };
  const meta = await getMeta();
  if (!force && meta.blockedUntil && meta.blockedUntil > Date.now()) return { ok: false, error: "eBay doğrulaması — bekliyor" };

  busy = true;
  try {
    if (!meta.lastSyncAt || Date.now() - meta.lastSyncAt > SYNC_MS) await syncList();
    const n = Math.min(MAX_PER_MINUTE, Math.max(1, Number(s.perMinute) || 1));
    let done = 0;
    for (let i = 0; i < n; i++) {
      const item = await nextDue();
      if (!item) break; // hepsine son 24 saatte bakıldı
      const r = await checkOne(item);
      done++;
      if (r === "blocked") break;
    }
    await patchMeta({ current: null, lastTickAt: Date.now(), lastError: null });
    const hour = new Date().getHours();
    if (meta.reportDay !== today() && hour >= REPORT_HOUR) {
      await patchMeta({ reportDay: today() });
      await dailyReport().catch(() => {});
    }
    return { ok: true, done };
  } catch (err) {
    const error = String(err.message || err).slice(0, 200);
    await patchMeta({ current: null, lastError: error });
    return { ok: false, error };
  } finally {
    busy = false;
  }
}

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create("tick", { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("tick", { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "tick") tick().catch(() => {}); });
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL("panel/panel.html") }));

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg && msg.type) {
      case "SAVE_SETTINGS": {
        const cur = await getSettings();
        const next = { ...cur, ...msg.settings };
        next.perMinute = Math.min(MAX_PER_MINUTE, Math.max(1, Number(next.perMinute) || 1));
        next.lowDays = Math.min(90, Math.max(3, Number(next.lowDays) || 14));
        await chrome.storage.local.set({ [SETTINGS_KEY]: next });
        return { ok: true };
      }
      case "GET_STATE":
        return { ok: true, settings: await getSettings(), meta: await getMeta(), busy };
      case "SYNC_NOW":
        try { return { ok: true, total: await syncList() }; } catch (err) { return { ok: false, error: String(err.message || err) }; }
      case "TICK_NOW":
        return tick(true);
      case "TEST_TELEGRAM":
        return { ok: await telegram("✅ İlan Takip bağlandı — bildirimler buraya gelecek.").catch(() => false) };
      case "REPORT_NOW":
        await dailyReport();
        return { ok: true };
      default:
        return { ok: false, error: "Bilinmeyen istek" };
    }
  })().then(sendResponse, (err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
  return true;
});
