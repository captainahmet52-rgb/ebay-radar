// Lean eBay Satış Okuyucu — arka plan (servis çalışanı).
// Akış: kuyruktan 1 iş kirala → tek arka plan sekmesinde eBay satın alma geçmişini aç → tabloyu oku →
// sonucu sunucuya gönder. Sunucuyla tüm konuşma buradan. eBay'e fetch YOK (bot kontrolü çıkıyor), sayfa gerçek sekmede açılır.
// SERT KURAL: bot kontrolünü/CAPTCHA'yı geçmeye çalışmaz, yeniden yükleme döngüsü yapmaz; giriş/şifreyle ilgilenmez.
importScripts("parser.js");

const SERVER = "https://leanautomation.pro";
const KEY_RE = /^lean_scan_[A-Za-z0-9_-]{20,}$/;
const TICK = "lean-tick";
const HEARTBEAT = "lean-heartbeat";
const HEARTBEAT_MIN = 2;
const DAILY_CAP = 300; // UTC günü (sunucudaki utcDay ile aynı)
const EMPTY_QUEUE_MS = 10 * 60_000;
const WAIT_SERVER_MS = 2 * 60_000; // sunucu "active" değilken yeniden sorma aralığı
const RETRY_NET_MS = 3 * 60_000;
const LOCK_STALE_MS = 5 * 60_000;
const BREAK_AFTER_FAILS = 3;
const BREAK_MS = 60 * 60_000;
const LOAD_TIMEOUT_MS = 45_000;
const MAX_EVENTS = 20;
const MARKET_HOST = { US: "https://www.ebay.com", UK: "https://www.ebay.co.uk" };
const ITEM_RE = /^\d{9,15}$/;
const SELLER_RE = /^seller:[a-z0-9][a-z0-9._*!-]{1,63}$/; // sunucudaki cleanValue ile aynı
const ERROR_TITLE_RE = /error page \| ebay/i;

const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get: (keys) => chrome.storage.local.get(keys),
  set: (obj) => chrome.storage.local.set(obj),
};

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function api(path, body) {
  const { apiKey = "" } = await store.get(["apiKey"]);
  if (!KEY_RE.test(apiKey)) throw new ApiError("Anahtar girilmemiş ya da geçersiz", 401);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  let res;
  try {
    res = await fetch(SERVER + path, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
      body: JSON.stringify(body || {}),
    });
  } catch (e) {
    throw new ApiError(e.name === "AbortError" ? "Sunucu 45 sn içinde yanıt vermedi" : "Sunucuya bağlanılamadı", 0);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError("Sunucu JSON döndürmedi (HTTP " + res.status + ")", res.status);
  }
  if (!res.ok) throw new ApiError(data.error || "HTTP " + res.status, res.status);
  return data;
}

// ---------- durum / olay günlüğü ----------
async function addEvent(text) {
  const { events = [] } = await store.get(["events"]);
  await store.set({ events: [{ t: Date.now(), text }, ...events].slice(0, MAX_EVENTS) });
}
const setStatus = (statusText, extra = {}) => store.set({ statusText, ...extra });

async function todayCount() {
  const { countDay, countToday = 0 } = await store.get(["countDay", "countToday"]);
  return countDay === utcDay() ? countToday : 0;
}
async function bumpCount() {
  await store.set({ countDay: utcDay(), countToday: (await todayCount()) + 1 });
}

// ---------- zamanlama (tek seferlik alarm; uyuyan servis çalışanı alarmla uyanır) ----------
async function schedule(delayMs) {
  const when = Date.now() + Math.max(5_000, delayMs);
  await chrome.alarms.create(TICK, { when });
  await store.set({ nextAt: when });
}

async function ensureHeartbeatAlarm() {
  if (!(await chrome.alarms.get(HEARTBEAT))) await chrome.alarms.create(HEARTBEAT, { periodInMinutes: HEARTBEAT_MIN });
}

// Servis çalışanı her açıldığında (Chrome yeniden açıldı / uyandı) çalışma sürüyorsa zamanlayıcıları yeniden kur
async function resume() {
  const { running, nextAt = 0 } = await store.get(["running", "nextAt"]);
  if (!running) return;
  await ensureHeartbeatAlarm();
  if (!(await chrome.alarms.get(TICK))) await schedule(Math.max(5_000, nextAt - Date.now()));
}
chrome.runtime.onInstalled.addListener(resume);
chrome.runtime.onStartup.addListener(resume);
resume();

// ---------- sunucu nabzı ----------
async function heartbeat() {
  const d = await api("/api/scanner/heartbeat", { version: chrome.runtime.getManifest().version });
  const a = d.agent || {};
  await store.set({ agentName: a.name || null, agentStatus: a.status || "active", agentMarket: a.market || "US", agentRole: a.role || null });
  return a;
}

// ---------- tek arka plan sekmesi ----------
async function getTab() {
  const { tabId } = await store.get(["tabId"]);
  if (tabId != null) {
    try {
      return await chrome.tabs.get(tabId);
    } catch {
      /* sekme kapatılmış */
    }
  }
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  await store.set({ tabId: tab.id });
  return tab;
}

function navigate(tabId, url) {
  return new Promise((resolve) => {
    const done = (ok) => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve(ok);
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === "complete") done(true);
    };
    const timer = setTimeout(() => done(false), LOAD_TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.update(tabId, { url, active: false }).catch(() => done(false));
  });
}

// Sayfaya enjekte edilir (kendi içinde eksiksiz olmalı). User ID (alıcı) hücresi HİÇ okunmaz.
function readHistoryDom() {
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const out = { url: location.href, title: clean(document.title).slice(0, 120), heading: "", hasTable: false, headers: [], rows: [], bodyHead: "", noPurchases: false };
  // Sayfada boş metinli h1 olabilir: başlığı boş olmayan ilk h1/h2'den al
  const h = Array.from(document.querySelectorAll("h1, h2")).find((x) => clean(x.textContent));
  if (h) out.heading = clean(h.textContent).slice(0, 120);
  const bodyText = clean(document.body ? document.body.innerText : "");
  out.noPurchases = /no purchases have been made/i.test(bodyText); // metnin kendisi gönderilmez
  const table = document.querySelector("table.app-table__table");
  if (!table) {
    // Tablo yokken yalnız sayfa türünü anlamak için (yerelde kalır, sunucuya gitmez)
    out.bodyHead = bodyText.slice(0, 1500).toLowerCase();
    return out;
  }
  out.hasTable = true;
  const headCells = table.querySelectorAll("thead th");
  out.headers = Array.from(headCells.length ? headCells : (table.querySelector("tr") || { children: [] }).children).map((c) => clean(c.textContent));
  const userIdx = out.headers.findIndex((x) => /user\s*id/i.test(x));
  const trs = Array.from(table.querySelectorAll("tbody tr")).slice(0, 5000);
  out.rows = trs.map((tr) => Array.from(tr.children).map((c, i) => (i === userIdx ? "" : clean(c.textContent))));
  return out;
}

async function readTab(tabId) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readHistoryDom });
  return res && res.result;
}

// Arama sayfası özeti; kart metninden satıcı/alıcı bilgisi okunmaz.
function readSearchDom() {
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const body = clean(document.body ? document.body.innerText : "");
  const head = Array.from(document.querySelectorAll("h1, h2")).map((x) => clean(x.textContent)).find(Boolean) || "";
  const totalMatch = /([\d,]+)\+?\s+results\b/i.exec(head);
  const cards = [];
  let stopped = false;
  const list = document.querySelector("ul.srp-results");
  const cardsList = list ? Array.from(list.querySelectorAll(":scope > li")) : Array.from(document.querySelectorAll(".srp-river-results li"));
  for (const li of cardsList) {
    const text = clean(li.innerText);
    if (/results matching fewer words/i.test(text)) { stopped = true; continue; }
    if (stopped) continue;
    const link = li.querySelector('a[href*="/itm/"]');
    const match = link && /\/itm\/(?:[^/?]+\/)?(\d{9,15})(?:[/?#]|$)/.exec(link.href);
    if (!match) continue;
    const titleNode = Array.from(li.querySelectorAll(".s-item__title, .s-card__title, [role=heading]")).find((node) => clean(node.textContent));
    const title = clean(titleNode ? titleNode.textContent : "").replace(/New Listing|Opens in a new window or tab/gi, "").trim();
    const priceNode = li.querySelector(".s-item__price, .s-card__price") || li.querySelector("[class*=price]");
    const priceText = clean(priceNode && priceNode.textContent);
    const priceMatch = /[$£]\s*([\d,]+(?:\.\d{1,2})?)/.exec(priceText);
    const price = priceMatch ? Number(priceMatch[1].replace(/,/g, "")) : null;
    const sold = /\bSold\s+(?:\d{1,2}\s+[A-Za-z]{3,9}|[A-Za-z]{3,9}\s+\d{1,2}),?\s+\d{4}/i.exec(text);
    cards.push({ itemId: match[1], title, price: Number.isFinite(price) ? price : null, soldText: sold ? sold[0] : "" });
    if (cards.length >= 240) break;
  }
  return { url: location.href, title: clean(document.title).slice(0, 120), bodyHead: body.slice(0, 1500).toLowerCase(), total: totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : null, noResults: /no exact matches found|0 results found/i.test(body), cards };
}

async function readSearchTab(tabId) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readSearchDom });
  return res && res.result;
}

// Okuma hatasının nedeni: yalnız alan adı (tam adres ve sayfa metni asla gönderilmez)
async function readError(tabId, e) {
  let where = "";
  try {
    const url = new URL((await chrome.tabs.get(tabId)).url);
    // Chrome hata sayfasında sekme adresi asıl adres kalabilir; hata mesajından da anlaşılır
    where = url.protocol === "chrome-error:" || /error page/i.test(e && e.message) ? "tarayıcı hatası" : url.hostname;
  } catch {
    /* sekme/adres yok */
  }
  return "sayfa okunamadı" + (where ? ` (${where})` : "");
}

// ---------- tek iş ----------
// Döner: { kind: "ok"|"fail"|"captcha"|"login", ... }
async function processItem(item, market) {
  if (item.kind === "ebay_search") return processSearch(item, market);
  if (!ITEM_RE.test(String(item.value))) return { kind: "fail", error: "geçersiz ilan numarası" };
  const url = (MARKET_HOST[market] || MARKET_HOST.US) + "/bin/purchaseHistory?item=" + item.value;
  const tab = await getTab();
  if (!(await navigate(tab.id, url))) return { kind: "fail", error: "sayfa zamanında açılmadı" };
  let snap = null;
  let type = "unknown";
  // Tablo geç gelebilir: yeniden YÜKLEMEden, yalnız DOM'u birkaç kez oku
  for (let i = 0; i < 3; i++) {
    await sleep(rand(1800, 3200));
    try {
      snap = await readTab(tab.id);
    } catch (e) {
      return { kind: "fail", error: await readError(tab.id, e) };
    }
    type = globalThis.LeanEbayParser.classifyPage(snap);
    // Tablo geç dolabilir: geçmiş sayfası ama ne başlık sütunu ne "satış yok" metni varsa okumaya devam
    if (type !== "unknown" && !(type === "history" && !snap.headers.length && !snap.noPurchases)) break;
  }
  if (type === "captcha") return { kind: "captcha", tabId: tab.id };
  if (type === "signin") return { kind: "login" };
  if (ERROR_TITLE_RE.test(snap.title)) return { kind: "fail", error: "eBay hata sayfası" };
  if (type !== "history") return { kind: "fail", error: "sayfa tanınmadı" };
  const parsed = globalThis.LeanEbayParser.parseHistory({ headers: snap.headers, rows: snap.rows, noPurchases: snap.noPurchases }, Date.now());
  return parsed.ok ? { kind: "ok", result: parsed.result } : { kind: "fail", error: parsed.error };
}

async function processSearch(item, market) {
  const keyword = String(item.value || "");
  const seller = keyword.startsWith("seller:");
  if (seller ? !SELLER_RE.test(keyword) : keyword.length < 2 || keyword.length > 80 || keyword.includes(",")) return { kind: "fail", error: "geçersiz arama kelimesi" };
  const query = seller ? "_ssn=" + encodeURIComponent(keyword.slice("seller:".length)) : "_nkw=" + encodeURIComponent(keyword);
  // _sop=13: en son satılan önce (yalnız satıcı sayfası)
  const url = (MARKET_HOST[market] || MARKET_HOST.US) + "/sch/i.html?" + query + "&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1&LH_ItemCondition=1000&_ipg=240" + (seller ? "&_sop=13" : "") + "&rt=nc";
  const tab = await getTab();
  if (!(await navigate(tab.id, url))) return { kind: "fail", error: "sayfa zamanında açılmadı" };
  let snap = null;
  let type = "unknown";
  for (let i = 0; i < 3; i++) {
    await sleep(rand(1800, 3200));
    try { snap = await readSearchTab(tab.id); } catch (e) { return { kind: "fail", error: await readError(tab.id, e) }; }
    type = LeanEbayParser.classifyPage({ ...snap, hasTable: false, heading: "" });
    if (type !== "unknown" || snap.noResults || snap.cards.length) break;
  }
  if (type === "captcha") return { kind: "captcha", tabId: tab.id };
  if (type === "signin") return { kind: "login" };
  if (ERROR_TITLE_RE.test(snap.title)) return { kind: "fail", error: "eBay hata sayfası" };
  const parsed = LeanEbayParser.parseSoldSearch(snap, seller ? Date.now() : undefined);
  return parsed.ok ? { kind: "ok", result: parsed.result } : { kind: "fail", error: parsed.error };
}

async function onFail(item, error) {
  await api("/api/scanner/requests/results", { results: [{ id: item.id, ok: false, error: String(error).slice(0, 200) }] }).catch(() => {});
  await bumpCount();
  const { failStreak = 0 } = await store.get(["failStreak"]);
  const streak = failStreak + 1;
  await addEvent(`${item.value}: okunamadı (${error})`);
  if (streak >= BREAK_AFTER_FAILS) {
    await store.set({ failStreak: 0, breakUntil: Date.now() + BREAK_MS });
    await addEvent("Art arda 3 sayfa okunamadı — 1 saat mola");
    return;
  }
  await store.set({ failStreak: streak });
}

async function runOnce() {
  const s = await store.get(["running", "apiKey", "verifyHold", "breakUntil", "agentMarket"]);
  if (!s.running || !s.apiKey) return;
  const now = Date.now();
  if ((await todayCount()) >= DAILY_CAP) {
    const nextDay = Date.parse(utcDay(now + 86_400_000) + "T00:00:00Z");
    await setStatus(`Günlük tavan doldu (${DAILY_CAP}); UTC gece yarısından sonra devam`);
    return schedule(nextDay - now + rand(60_000, 300_000));
  }
  if (s.breakUntil && s.breakUntil > now) {
    await setStatus("Art arda okunamayan sayfalar yüzünden mola");
    return schedule(s.breakUntil - now);
  }

  let agent;
  try {
    agent = await heartbeat();
  } catch (e) {
    await setStatus("Sunucu: " + e.message);
    return schedule(e.status === 401 ? EMPTY_QUEUE_MS : RETRY_NET_MS);
  }
  if (agent.status !== "active") {
    await setStatus(agent.status === "captcha" ? "Doğrulama bekleniyor — elle geçip popup'ta \"Doğrulamayı geçtim\"e bas" : "Sunucu dinlendiriyor, bekleniyor");
    return schedule(WAIT_SERVER_MS);
  }
  if (s.verifyHold) await store.set({ verifyHold: false }); // sunucu yeniden aktif → bekleme bitti

  let lease;
  try {
    lease = await api("/api/scanner/requests/lease", { limit: 1 });
  } catch (e) {
    await setStatus("Sunucu: " + e.message);
    return schedule(RETRY_NET_MS);
  }
  if (lease.status && lease.status !== "active") {
    await setStatus("Sunucu dinlendiriyor, bekleniyor");
    return schedule(WAIT_SERVER_MS);
  }
  const item = (lease.items || [])[0];
  if (!item) {
    await setStatus("Kuyruk boş; 10 dk sonra yeniden sorulacak");
    return schedule(EMPTY_QUEUE_MS);
  }

  await setStatus(`Okunuyor: ${item.value}`);
  const out = await processItem(item, item.market || agent.market).catch(() => ({ kind: "fail", error: "beklenmeyen hata" }));
  if (out.kind === "captcha") {
    await api("/api/scanner/captcha", {}).catch(() => {});
    await chrome.tabs.update(out.tabId, { active: true }).catch(() => {}); // insan görsün; sayfaya DOKUNMA
    await store.set({ verifyHold: true });
    await addEvent("eBay doğrulaması çıktı — geçmeye çalışılmadı, sunucuya bildirildi");
    await setStatus("eBay doğrulaması çıktı — elle geçip popup'ta \"Doğrulamayı geçtim\"e bas");
    return schedule(WAIT_SERVER_MS);
  }
  if (out.kind === "login") {
    await api("/api/scanner/requests/results", { results: [{ id: item.id, ok: false, error: "eBay girişi gerekli" }] }).catch(() => {});
    await chrome.alarms.clear(TICK);
    await store.set({ running: false, loginNeeded: true, nextAt: 0 });
    await addEvent("eBay girişi isteniyor — durduruldu");
    return setStatus("eBay girişi gerekli");
  }
  if (out.kind === "fail") {
    await onFail(item, out.error);
  } else {
    const d = await api("/api/scanner/requests/results", { results: [{ id: item.id, ok: true, result: out.result }] }).catch((e) => ({ error: e.message }));
    await bumpCount();
    await store.set({ failStreak: 0 });
    await addEvent(d.error ? `${item.value}: gönderilemedi (${d.error})` : item.kind === "ebay_search" ? `${item.value}: ${out.result.items.length} ürün` : `${item.value}: ${out.result.state === "none" ? "satış yok" : out.result.sales.length + " satır"}`);
  }
  await setStatus("Sıradaki iş bekleniyor");
  const { doneSinceBreak = 0, breakAt: storedBreakAt } = await store.get(["doneSinceBreak", "breakAt"]);
  const breakAt = storedBreakAt || Math.floor(rand(12, 21));
  const gap = LeanEbayParser.nextGapMs({ doneSinceBreak, breakAt });
  await store.set({ doneSinceBreak: gap.isBreak ? 0 : doneSinceBreak + 1, breakAt: gap.nextBreakAt });
  if (gap.isBreak) await addEvent(`Kısa mola: ${Math.round(gap.ms / 60_000)} dk`);
  return schedule(gap.ms);
}

// Üst üste tick engeli: bellekte bayrak + saklamada bayat olabilen kilit (servis çalışanı ölürse 5 dk sonra düşer)
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const { lockAt = 0 } = await store.get(["lockAt"]);
    if (Date.now() - lockAt < LOCK_STALE_MS) {
      await schedule(60_000); // önceki tur sürüyor olabilir; kilit bayatlayınca devralınır
      return;
    }
    await store.set({ lockAt: Date.now() });
    try {
      await runOnce();
    } catch (e) {
      await addEvent("Beklenmeyen hata: " + String(e && e.message).slice(0, 100));
    } finally {
      await chrome.storage.local.remove("lockAt");
    }
    const { running } = await store.get(["running"]);
    if (running && !(await chrome.alarms.get(TICK))) await schedule(5 * 60_000); // zincir hiç kopmasın
  } finally {
    busy = false;
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK) return tick();
  if (alarm.name === HEARTBEAT) {
    return store.get(["running"]).then((s) => (s.running ? heartbeat().catch(() => {}) : undefined));
  }
});

// ---------- popup komutları ----------
const handlers = {
  START: async () => {
    const { apiKey } = await store.get(["apiKey"]);
    if (!KEY_RE.test(apiKey || "")) throw new Error("Önce anahtarı kaydet");
    await store.set({ running: true, loginNeeded: false, failStreak: 0, breakUntil: 0 });
    await setStatus("Başlatıldı");
    await addEvent("Başlatıldı");
    await ensureHeartbeatAlarm();
    await schedule(5_000);
  },
  STOP: async () => {
    await store.set({ running: false, nextAt: 0 });
    await chrome.alarms.clear(TICK);
    await chrome.alarms.clear(HEARTBEAT);
    await setStatus("Durduruldu");
    await addEvent("Durduruldu");
  },
  CLEARED: async () => {
    await api("/api/scanner/captcha/cleared", {});
    await store.set({ verifyHold: false, agentStatus: "active" });
    await addEvent("Doğrulama geçildi, devam");
    const { running } = await store.get(["running"]);
    if (running) await schedule(10_000);
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = msg && sender.id === chrome.runtime.id && handlers[msg.type];
  if (!h) return;
  h()
    .then(() => sendResponse({ ok: true }))
    .catch((e) => sendResponse({ ok: false, error: e.message }));
  return true;
});
