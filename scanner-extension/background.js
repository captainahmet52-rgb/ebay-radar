// Sunucuyla tüm iletişim buradan yapılır (Amazon sayfasının CORS kısıtlamalarına takılmamak için).
const DEFAULT_SERVER = "https://leanautomation.pro";
const MARKET_DOMAIN = { US: "https://www.amazon.com", UK: "https://www.amazon.co.uk" };
// Sunucudaki rol → eklenti modu: asin = ASIN Toplayıcı, product = Veri Gönderici, stock = Stok Kontrol
const ROLE_MODE = { asin: "collector", product: "product", stock: "stock" };
const MAX_LEASE = { requests: 20, stock: 25 };      // sunucunun tek seferde izin verdiği iş
const MAX_SEND = { requests: 20, stock: 25 };       // sunucunun tek çağrıda kabul ettiği sonuç
const MAX_BODY_BYTES = 1_800_000;                   // sunucu sınırı 2 MB
const HEARTBEAT_ALARM = "lean-heartbeat";
const HEARTBEAT_EVERY_MIN = 2;                      // sunucu 10 dk nabız gelmezse eklentiyi çevrimdışı sayar
const THROTTLE_RATIO = 3;                           // 1 sn'lik zamanlayıcı 3 katından uzun sürüyorsa Chrome kısıyor demektir
const DRIFT_FRESH_MS = 5 * 60000;                   // bundan eski ölçüm sayılmaz (sayfa kapanmış olabilir)

async function config() {
  const { serverUrl = DEFAULT_SERVER, apiKey = "" } = await chrome.storage.local.get(["serverUrl", "apiKey"]);
  return { base: serverUrl.trim().replace(/\/+$/, ""), apiKey: apiKey.trim() };
}

class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// path: "/api/scanner/heartbeat" gibi temel adrese göre yol, ya da tam adres (https://...)
async function api(path, options = {}) {
  const { base, apiKey } = await config();
  if (!base) throw new ApiError("Sunucu adresi girilmemiş", 0);
  const url = /^https?:\/\//i.test(path) ? path : base + path;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  let res;
  try {
    res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: "Bearer " + apiKey } : {})
      }
    });
  } catch (e) {
    throw new ApiError(e.name === "AbortError" ? "Sunucu 45 sn içinde yanıt vermedi" : "Sunucuya bağlanılamadı (" + e.message + ")", 0);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); }
    catch { throw new ApiError(`Sunucu JSON döndürmedi (HTTP ${res.status})`, res.status); }
  }
  if (!res.ok) throw new ApiError(data.error || data.message || `HTTP ${res.status}`, res.status);
  return data;
}

const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body || {}) });
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(n) || lo)));

// Bu eklentinin Lean'deki adı ("Stok kontrol 7"): sunucu heartbeat'te bildirir.
// Araç çubuğundaki simgenin üstünde numarası, üzerine gelince tam adı görünür;
// Kaptan Paneli'ndeki kartla hangi Chrome'daki eklentinin eşleştiği buradan anlaşılır.
// Rozet: adın ilk harfi + numarası — "Stok kontrol 7" → S7, "Ürün verisi 2" → Ü2,
// "Stok kontrol 3 (KfrC)" → S3 (tam ad simgenin üzerine gelince görünür).
function badgeFor(name) {
  const n = String(name || "").trim();
  const m = n.match(/(\d+)\s*(\([^)]*\))?\s*$/);
  const first = n.charAt(0).toLocaleUpperCase("tr-TR");
  return m ? (first + m[1]).slice(0, 4) : n.replace(/\s+/g, "").slice(0, 3);
}
// Rozet yeşil; Amazon doğrulaması beklerken ya da sunucu dinlendirirken kırmızı
async function showName(name, alert) {
  try {
    await chrome.action.setBadgeText({ text: name ? badgeFor(name) : "" });
    await chrome.action.setBadgeBackgroundColor({ color: alert ? "#b12704" : "#16a34a" });
    await chrome.action.setTitle({ title: name ? "Amazon Otomatik Arama — " + name : "Amazon Otomatik Arama" });
  } catch (e) { /* rozet konulamadı — önemsiz */ }
}
async function refreshBadge() {
  const s = await chrome.storage.local.get(["serviceName", "verifyHold", "agentStatus"]);
  await showName(s.serviceName || null, !!s.verifyHold || (s.agentStatus && s.agentStatus !== "active"));
}

// Sunucunun tempo ayarını (ms) popup ayar anahtarlarına çevirir. Kullanıcının elle değiştirdiği
// değerler (userSet) bunların üstüne geçer — o karar içerik script'lerinde ve popup'ta verilir.
function mapPace(role, p) {
  if (!p || typeof p !== "object") return {};
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const sec = (ms) => (num(ms) ? Math.round(ms / 1000) : null);
  const min = (ms) => (num(ms) ? Math.round((ms / 60000) * 10) / 10 : null);
  const raw = role === "asin"
    ? { betweenMin: sec(p.gapMin), betweenMax: sec(p.gapMax), roundMax: num(p.batch) && Math.round(p.batch),
        restMin: min(p.breakMin), restMax: min(p.breakMax) }
    : { pOpenMin: sec(p.gapMin), pOpenMax: sec(p.gapMax), pBreakEvery: num(p.breakEvery) && Math.round(p.breakEvery),
        pBreakMin: sec(p.breakMin), pBreakMax: sec(p.breakMax), pBatchSize: num(p.batch) && Math.round(p.batch) };
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v != null));
}

// POST /api/scanner/heartbeat: ad, rol, site, durum ve tempo. /ping'in yerini tutar.
// Sayfadaki zamanlayıcı ölçümü (lean-shared.js → timerDrift) taze ise kısılıyor mu bilgisi; değilse alan hiç gönderilmez
async function throttleFlag() {
  const { timerDrift } = await chrome.storage.local.get(["timerDrift"]);
  if (!timerDrift || !Number.isFinite(timerDrift.at) || Date.now() - timerDrift.at > DRIFT_FRESH_MS) return {};
  return { throttled: Number(timerDrift.ratio) > THROTTLE_RATIO };
}

async function serverHeartbeat() {
  let data;
  try {
    data = await post("/api/scanner/heartbeat", { version: chrome.runtime.getManifest().version, ...(await throttleFlag()) });
  } catch (e) {
    if (e.status === 401) await chrome.storage.local.set({ agentStatus: "disabled", agentRestUntil: null });
    throw e;
  }
  const a = data.agent || {};
  const mode = ROLE_MODE[a.role] || null;
  const cur = await chrome.storage.local.get(["mode"]);
  const update = {
    serviceName: a.name || null,
    agentRole: a.role || null,
    agentMarket: a.market || null,
    agentStatus: a.status || "active",
    agentRestUntil: a.restUntil ? Date.parse(a.restUntil) || null : null,
    serverKeyMode: mode,
    paceSettings: mapPace(a.role, data.pace),
    lastHeartbeatAt: Date.now()
  };
  // Rol sunucuda belirlenir; değiştiyse mod da değişir ve çalışma durur (kalan işler zaten kira süresiyle düşer)
  if (mode && (cur.mode || "collector") !== mode) Object.assign(update, { mode, running: false });
  await chrome.storage.local.set(update);
  await refreshBadge();
  return { name: a.name || null, mode, role: a.role || null, market: a.market || null, status: update.agentStatus, restUntil: update.agentRestUntil };
}

// Rozet her uyanışta kayıttan geri konur (ağ yok). Siteye yalnız Chrome açılınca, eklenti
// kurulunca/güncellenince ve ÇALIŞIRKEN 2 dk'da bir sorulur: boştayken sorulsaydı takılmış bir
// eklenti bile panelde "çalışıyor" görünürdü.
refreshBadge();
async function refreshName() {
  const { apiKey } = await chrome.storage.local.get(["apiKey"]);
  if (apiKey) serverHeartbeat().catch(() => {});
}
chrome.runtime.onInstalled.addListener(refreshName);
chrome.runtime.onStartup.addListener(refreshName);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.serviceName || changes.verifyHold || changes.agentStatus)) refreshBadge();
});

// İçerik script'i için kısılmayan zamanlayıcı (en fazla 25 sn'lik parçalar)
const sleepMs = (ms) => new Promise((r) => setTimeout(() => r({ slept: ms }), Math.min(Math.max(0, ms), 25000)));

// ---------------- sonuç biçimlendirme (Lean sunucusunun beklediği şekle) ----------------
const CURRENCY_CODES = { "$": "USD", "£": "GBP", "€": "EUR", "CA$": "CAD", "A$": "AUD", "¥": "JPY" };
const currencyCode = (sym) => CURRENCY_CODES[sym] || (sym ? String(sym) : null);

// Arama kartı → Radar'ın okuduğu alanlar (asin, title, price, currency, rating, reviews, position, page,
// sponsored, prime, imageUrl) + orijinalin topladığı ek alanlar.
function keywordItem(a, level) {
  const core = {
    asin: a.asin, title: a.title || "", price: a.price ?? null, currency: currencyCode(a.currency),
    rating: a.rating ?? null, reviews: a.review_count ?? null, position: a.position ?? null, page: a.page ?? null,
    sponsored: !!a.sponsored, prime: !!a.prime, imageUrl: a.image || null
  };
  if (level === 0) return { ...a, ...core };
  return { ...core, brand: a.brand || null, price_text: a.price_text || "", list_price: a.list_price ?? null,
    bought_past_month: a.bought_past_month ?? null, url: a.url || "" };
}

function keywordResult(p) {
  const asins = p.asins || [];
  const build = (level, list) => ({
    keyword: p.keyword, status: p.status, pages_scanned: p.pages_scanned, marketplace: p.marketplace,
    prime_only: p.prime_only, prime_filter_applied: p.prime_filter_applied, result_count: p.result_count,
    result_count_text: p.result_count_text, brands_sidebar: level === 0 ? p.brands_sidebar : (p.brands_sidebar || []).slice(0, 40),
    search_url: p.search_url, asin_count: asins.length, scanned_at: p.scanned_at, client_version: p.client_version,
    items: list.map((a) => keywordItem(a, level))
  });
  let result = build(0, asins);
  if (JSON.stringify(result).length > MAX_BODY_BYTES) result = build(1, asins);
  let list = asins;
  while (list.length > 1 && JSON.stringify(result).length > MAX_BODY_BYTES) {
    list = list.slice(0, Math.floor(list.length * 0.8));
    result = build(1, list);
  }
  return result;
}

// Sonuçları hem adet hem bayt sınırına göre parçalara böler
function splitBatches(items, maxCount) {
  const out = [];
  let cur = [], size = 0;
  for (const it of items) {
    const len = JSON.stringify(it).length;
    if (cur.length && (cur.length >= maxCount || size + len > MAX_BODY_BYTES)) { out.push(cur); cur = []; size = 0; }
    cur.push(it); size += len;
  }
  if (cur.length) out.push(cur);
  return out;
}

// Kiralama yanıtında sunucu eklentiyi çalıştırmıyorsa (dinlenme/CAPTCHA) durumu kaydet
async function noteStatus(status) {
  if (status && status !== "active") await chrome.storage.local.set({ agentStatus: status });
}

const handlers = {
  HEARTBEAT: async (msg, sender) => {
    const update = { wdLastBeat: Date.now() };
    if (sender && sender.tab && sender.tab.id != null) update.wdTabId = sender.tab.id;
    const { wdReloads = 0 } = await chrome.storage.local.get("wdReloads");
    if (wdReloads) update.wdReloads = 0; // sayfa toparlandı
    await chrome.storage.local.set(update);
    return { ok: true };
  },
  SLEEP: (msg) => sleepMs(Number(msg.ms) || 0),
  PING_SERVER: () => serverHeartbeat(),

  // ASIN Toplayıcı modu: kelime kirala / sonuç gönder
  FETCH_KEYWORDS: async (msg) => {
    const d = await post("/api/scanner/requests/lease", { limit: clamp(msg.count, 1, MAX_LEASE.requests) });
    await noteStatus(d.status);
    return {
      status: d.status || "active",
      keywords: (d.items || []).map((i) => ({ id: i.id, keyword: i.value }))
    };
  },
  SEND_RESULTS: async (msg) => {
    const p = msg.payload || {};
    // "sonuç bulunamadı" da geçerli (boş) bir sonuçtur; yeniden denenmesin
    const d = await post("/api/scanner/requests/results", { results: [{ id: String(msg.id), ok: true, result: keywordResult(p) }] });
    return { done: d.done || 0 };
  },

  // Veri Gönderici ve Stok Kontrol modları: iş kirala / sonuç gönder
  PRODUCT_NEXT: async (msg) => {
    const { mode } = await chrome.storage.local.get("mode");
    if (mode === "stock") {
      const d = await post("/api/scanner/stock/lease", { limit: clamp(msg.count, 1, MAX_LEASE.stock) });
      await noteStatus(d.status);
      return { status: d.status || "active", items: (d.items || []).map((i) => ({ asin: i.asin, productId: i.productId, market: i.market })) };
    }
    const d = await post("/api/scanner/requests/lease", { limit: clamp(msg.count, 1, MAX_LEASE.requests) });
    await noteStatus(d.status);
    return { status: d.status || "active", items: (d.items || []).map((i) => ({ asin: i.value, id: i.id, market: i.market })) };
  },
  // items: [{kind: "product" | "stock", body}] — body içerik script'inde sunucu biçiminde hazırlanır
  PRODUCT_RESULTS: async (msg) => {
    const items = msg.items || [];
    let saved = 0;
    const product = items.filter((i) => i.kind === "product").map((i) => i.body);
    const stock = items.filter((i) => i.kind === "stock").map((i) => i.body);
    for (const part of splitBatches(product, MAX_SEND.requests)) {
      const d = await post("/api/scanner/requests/results", { results: part });
      saved += d.done || 0;
    }
    for (const part of splitBatches(stock, MAX_SEND.stock)) {
      const d = await post("/api/scanner/stock/results", { results: part });
      saved += d.accepted || 0;
    }
    return { saved };
  },

  // Amazon doğrulama sayfası: bildir / geçildi / dikkat çek
  CAPTCHA_REPORT: async () => {
    const d = await post("/api/scanner/captcha", {});
    await chrome.storage.local.set({ agentStatus: d.status || "resting", agentRestUntil: d.restUntil ? Date.parse(d.restUntil) || null : null });
    return d;
  },
  CAPTCHA_CLEARED: async () => {
    const d = await post("/api/scanner/captcha/cleared", {});
    await chrome.storage.local.set({ agentStatus: "active", agentRestUntil: null });
    return d;
  },
  ATTENTION: async (msg, sender) => {
    await bringToFront(sender && sender.tab);
    await beep(sender && sender.tab);
    return { ok: true };
  }
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return;
  handler(msg, sender)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: e.message, status: e.status || 0 }));
  return true; // asenkron yanıt
});

// ===================== DİKKAT ÇEKME (doğrulama sayfası için) =====================
// Yalnız sekmeyi/pencereyi öne getirir ve bip çalar; sayfaya hiçbir şey yapmaz.
async function bringToFront(tab) {
  if (!tab || tab.id == null) return;
  try {
    await chrome.tabs.update(tab.id, { active: true });
    const win = await chrome.windows.get(tab.windowId);
    if (win.state === "minimized") await chrome.windows.update(tab.windowId, { state: "normal" });
    await chrome.windows.update(tab.windowId, { focused: true, drawAttention: true });
  } catch (e) { /* pencere kapanmış olabilir — önemsiz */ }
}

async function beep(tab) {
  try {
    const open = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    if (!open.length) {
      await chrome.offscreen.createDocument({
        url: "offscreen.html",
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Amazon doğrulama sayfası çıkınca uzak masaüstündeki kişiyi uyarmak için kısa bip"
      });
    }
    await chrome.runtime.sendMessage({ type: "OFFSCREEN_BEEP" });
    setTimeout(() => chrome.offscreen.closeDocument().catch(() => {}), 4000);
  } catch (e) {
    // Yedek: sayfadaki Web Audio ile çal (tarayıcı otomatik sesi engellerse sessiz kalabilir)
    if (tab && tab.id != null) chrome.tabs.sendMessage(tab.id, { type: "PAGE_BEEP" }).catch(() => {});
  }
}

// ===================== NABIZ (SUNUCU) =====================
// Çalışırken 2 dakikada bir sunucuya nabız. Sayfadan bekçi sinyali de taze olmalı:
// takılmış bir sayfa varken "çalışıyor" görünmemek için.
async function ensureAlarm(name, periodInMinutes) {
  const a = await chrome.alarms.get(name);
  if (!a) chrome.alarms.create(name, { periodInMinutes });
}

// ===================== DONMA BEKÇİSİ =====================
// Sayfa donarsa sayfadaki kod da durur. Bu yüzden kontrolü arka plan servisi yapar:
// çalışma açıkken belirlenen süre boyunca sayfadan sinyal gelmezse sekmeyi yeniler.
const WD = "otoArama-watchdog";
function ensureAlarms() {
  ensureAlarm(WD, 0.5);
  ensureAlarm(HEARTBEAT_ALARM, HEARTBEAT_EVERY_MIN);
}
chrome.runtime.onInstalled.addListener(ensureAlarms);
chrome.runtime.onStartup.addListener(ensureAlarms);
ensureAlarms();

async function wdLog(msg) {
  console.log("[Oto Arama • Bekçi] " + msg);
  await chrome.storage.local.set({ lastLog: new Date().toLocaleTimeString() + " — Bekçi: " + msg, wdLastMsg: new Date().toLocaleTimeString() + " — " + msg });
}

async function findAmazonTab(id) {
  if (id != null) { try { const t = await chrome.tabs.get(id); if (t && /amazon\./.test(t.url || t.pendingUrl || "")) return t; } catch (e) {} }
  const tabs = await chrome.tabs.query({ url: ["*://*.amazon.com/*", "*://*.amazon.co.uk/*"] });
  return tabs[0] || null;
}

async function onWatchdog() {
  const s = await chrome.storage.local.get(["running", "wdEnabled", "wdMinutes", "wdLastBeat", "wdLastAction", "wdTabId", "wdReloads", "wdTotal", "verifyHold", "agentMarket"]);
  if (!s.running || s.wdEnabled === false) return;
  if (s.verifyHold) return;                                 // doğrulama sayfasına DOKUNMA: insan geçecek
  const limit = Math.max(1, Number(s.wdMinutes) || 3) * 60000;
  const now = Date.now();
  if (now - (s.wdLastBeat || 0) < limit) return;            // sayfa yaşıyor
  if (now - (s.wdLastAction || 0) < limit) return;          // son yenilemeye zaman tanı

  const tries = (s.wdReloads || 0) + 1;
  const total = (s.wdTotal || 0) + 1;
  await chrome.storage.local.set({ wdReloads: tries, wdTotal: total, wdLastAction: now });
  const mins = Math.round((now - (s.wdLastBeat || now)) / 60000);
  let tab = await findAmazonTab(s.wdTabId);
  try {
    if (!tab) {
      tab = await chrome.tabs.create({ url: (MARKET_DOMAIN[s.agentMarket] || "https://www.amazon.com") + "/", active: true });
      await wdLog(`Amazon sekmesi bulunamadı, yeni sekme açıldı.`);
    } else if (tries <= 2) {
      await chrome.tabs.reload(tab.id, { bypassCache: tries === 2 });
      await wdLog(`Sayfa ${mins} dk'dır yanıt vermiyordu, yenilendi (${tries}. deneme).`);
    } else {
      // Üst üste yenileme işe yaramadıysa ana sayfaya git (kaldığı yerden devam eder)
      const origin = (() => { try { return new URL(tab.url).origin; } catch (e) { return "https://www.amazon.com"; } })();
      await chrome.tabs.update(tab.id, { url: origin + "/" });
      await wdLog(`Yenileme ${tries - 1} kez işe yaramadı, Amazon ana sayfası açıldı (${tries}. deneme).`);
    }
    await chrome.storage.local.set({ wdTabId: tab.id });
  } catch (e) {
    await wdLog("Sekme yenilenemedi: " + e.message);
  }
}

async function onHeartbeatAlarm() {
  const s = await chrome.storage.local.get(["running", "apiKey", "wdLastBeat", "wdMinutes"]);
  if (!s.running || !s.apiKey) return;
  const fresh = Date.now() - (s.wdLastBeat || 0) < (Math.max(1, Number(s.wdMinutes) || 3) + 1) * 60000;
  if (fresh) serverHeartbeat().catch(() => {});
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === WD) return onWatchdog();
  if (alarm.name === HEARTBEAT_ALARM) return onHeartbeatAlarm();
});
