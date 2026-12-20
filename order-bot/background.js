// Lean Automation — SİPARİŞ BOTU (arka plan)
//
// VDS'te 7/24 açık Chrome'da, ŞİRKETİN Amazon hesabı açıkken çalışır. Her bot TEK ülkenin
// botudur (popup'ta seçilir: US = amazon.com, UK = amazon.co.uk); iki ülke için iki VDS/Chrome
// kurulur. Ülke seçilmemişse bot HİÇBİR şey yapmaz. Müşteri panelde auto order'ı açmışsa:
//   1) Her dakika panele nabız gönderir ve boştaysa sıradaki siparişi ister
//      (para bu aşamada ÇEKİLMEZ).
//   2) Amazon'da alıcı adresini ekler (varsayılan yapar) → ürün stokta değilse
//      listedeki posta kodlarını sırayla dener → "Şimdi Al" → ödeme sayfasında
//      GERÇEK toplamı panele bildirir → panel kurala göre parayı çeker → izin
//      verirse siparişi verir → sipariş no'yu panele bildirir.
//   3) 2 saatte bir kendi ülkesinin "Siparişlerim"ini okur, takip numaralarını panele
//      yollar → panel eBay'e yükler.
//   4) Günde bir kayıp sipariş avı: takibi 3 günü geçen siparişlerin detay
//      sayfasını tek tek açar.
//
// Siparişler SIRAYLA verilir (alıcı adresi varsayılan yapıldığı için paralel alım
// adresleri karıştırır). Bot anahtarı = admin hesabının eklenti anahtarı.

// Saf korumalar (ülke/adres kontrolü, kesinlik, kilit) — guards.js, testlenebilir
importScripts("guards.js");
const G = globalThis.LeanBotGuards;

const SETTINGS_KEY = "bot_settings";
const TASK_KEY = "bot_task";
const LOG_KEY = "bot_log";
const SCAN_KEY = "bot_last_scan";

// market: bu botun ülkesi ("US" | "UK"); varsayılan YOK (boşsa bot çalışmaz)
const DEFAULT_SETTINGS = { apiBase: "https://leanautomation.pro", token: "", enabled: false, market: "" };
const DOMAINS = G.DOMAINS;
const VERSION = chrome.runtime.getManifest().version;
const HUNT_KEY = "bot_last_hunt";

const TICK_ALARM = "bot_tick";
const SCAN_ALARM = "bot_scan";
const HUNT_ALARM = "bot_hunt";
const HUNT_MIN = 24 * 60;
const TICK_MIN = 1;
const SCAN_MIN = 120;
const TASK_TIMEOUT_MS = 12 * 60_000; // bir sipariş en fazla 12 dk sürebilir

// ── Ayarlar, API, kayıt ────────────────────────────────────────────────────────
async function getSettings() {
  const d = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(d[SETTINGS_KEY] || {}) };
}

/** Panel çağrısı. Her POST'a ülke eklenir (market verilmezse botun ayarındaki ülke); ülke yoksa istek ÇIKMAZ. */
async function api(path, method = "GET", body, market) {
  const s = await getSettings();
  if (!s.token) throw new Error("Bot anahtarı girilmemiş");
  const m = G.parseMarket(market || s.market);
  if (!m) throw new Error("Bot ülkesi seçilmemiş");
  const res = await fetch(`${s.apiBase.replace(/\/$/, "")}${path}`, {
    method,
    headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json", "x-bot-version": VERSION },
    body: method === "GET" ? undefined : JSON.stringify({ ...(body || {}), market: m }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Panel hatası (${res.status})`);
  return json;
}

async function addLog(text) {
  const d = await chrome.storage.local.get(LOG_KEY);
  const log = Array.isArray(d[LOG_KEY]) ? d[LOG_KEY] : [];
  log.unshift({ at: Date.now(), text: String(text).slice(0, 240) });
  await chrome.storage.local.set({ [LOG_KEY]: log.slice(0, 40) });
}

function toast(id, title, message) {
  try {
    const r = chrome.notifications.create(id, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title,
      message: String(message).slice(0, 200),
    });
    if (r && typeof r.then === "function") r.then(() => {}, () => {});
  } catch {
    /* bildirim gösterilemedi — önemli değil */
  }
}

// ── Görev (tek seferde bir sipariş) ────────────────────────────────────────────
async function getTask() {
  return (await chrome.storage.local.get(TASK_KEY))[TASK_KEY] || null;
}
async function setTask(task) {
  if (task) await chrome.storage.local.set({ [TASK_KEY]: task });
  else await chrome.storage.local.remove(TASK_KEY);
}

/** "Siparişi ver"e basıldıysa sonuç belirsizdir: iade edilmez, kontrol bekler. */
function clickedPlace(task) {
  return task.step === "placing" || task.step === "placed_wait";
}

async function finishTask(result) {
  const task = await getTask();
  if (!task) return;
  await setTask(null); // önce kilit kalksın: rapor hata verse de bot takılmasın
  try {
    if (result.ok) {
      const r = await api(`/api/order-bot/orders/${task.orderId}`, "POST", {
        action: "placed",
        amazonOrderId: result.amazonOrderId,
        amazonTotalUsd: null,
      }, task.market);
      await addLog(`✓ Sipariş verildi ${result.amazonOrderId} · müşteriden $${(r.finalChargeUsd ?? 0).toFixed(2)}`);
    } else if (result.handled) {
      // Panel siparişi zaten Kaptan'a döndürdü (fiyat %30+ / bakiye) — ayrıca "failed" bildirilmez
      await addLog(`→ ${result.error}`);
      toast(`bot-kaptan-${task.orderId}`, "Sipariş Kaptan'a düştü", result.error || "");
    } else {
      // "Siparişi ver"e basıldıysa kesin=true gelse bile belirsiz sayılır (iade + tekrar deneme YOK)
      const certain = G.decideCertain(task.step, result.certain);
      await api(`/api/order-bot/orders/${task.orderId}`, "POST", {
        action: "failed",
        error: String(result.error || "bilinmeyen hata").slice(0, 280),
        certain,
      }, task.market);
      await addLog(`✗ ${certain ? "Verilemedi (iade edildi)" : "Sonuç belirsiz (kontrol bekliyor)"}: ${result.error}`);
      toast(`bot-fail-${task.orderId}`, "Sipariş botu: sipariş verilemedi", result.error || "");
    }
  } catch (err) {
    await addLog(`Panel bildirimi başarısız: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (task.tabId) chrome.tabs.remove(task.tabId).catch(() => {});
  }
}

async function startTask(t, market) {
  // Görev botun ülkesine + o ülkenin Amazon adresine ait değilse Amazon AÇILMAZ (yanlış hesaptan alım olmasın)
  const check = G.taskAllowed(t, market);
  if (!check.ok) {
    await addLog(`✗ ${check.error}`);
    await api(`/api/order-bot/orders/${t.orderId}`, "POST", { action: "failed", error: check.error, certain: true }, G.parseMarket(t.market) || market).catch(() => {});
    return;
  }
  const domain = t.domain;
  const tab = await chrome.tabs.create({ url: `${domain}/a/addresses/add?ref=la_bot`, active: true });
  await setTask({
    orderId: t.orderId,
    asin: t.asin,
    title: t.title,
    shipTo: t.shipTo,
    market: t.market,
    currency: t.currency,
    limitLocal: t.limitLocal,
    zips: Array.isArray(t.zips) ? t.zips : [],
    zipIndex: 0,
    zipUsed: null,
    tabId: tab.id,
    step: "address",
    startedAt: Date.now(),
  });
  await addLog(`→ Sipariş başladı (${t.market}): ${(t.title || t.asin).slice(0, 60)} → ${t.shipTo.name}, ${t.shipTo.zip}`);
}

/** Dakikada bir: nabız; askıda görev varsa kapat, yoksa sıradaki siparişi iste. */
async function tick() {
  const s = await getSettings();
  if (!s.enabled || !s.token) return;
  const market = G.parseMarket(s.market);
  if (!market) return; // ülke seçilmeden bot hiçbir şey yapmaz (nabız bile yok)
  const task = await getTask();
  await api("/api/order-bot/heartbeat", "POST", { version: VERSION, busy: Boolean(task) }, market).catch(() => {});
  if (task) {
    if (Date.now() - task.startedAt > TASK_TIMEOUT_MS) await finishTask({ ok: false, error: "Zaman aşımı (12 dk)" });
    return;
  }
  const { task: next } = await api("/api/order-bot/claim", "POST", {}, market);
  if (next) await startTask(next, market);
}

// ── Takip taraması ("Siparişlerim") ───────────────────────────────────────────
const ORDERS_PATH = "/gp/css/order-history?timeFilter=months-3";
const SCAN_MAX_PAGES = 5;
const SCAN_PAGE_SIZE = 10;
let scanning = false;
const checkoutLock = G.makeOnceLock();

function waitForTabLoad(tabId, timeoutMs = 45_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("Amazon sayfası zamanında yüklenmedi"));
    }, timeoutMs);
    const listener = (id, info) => {
      if (id !== tabId || info.status !== "complete") return;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      setTimeout(resolve, 1500);
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function execInTab(tabId, func) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func });
  return res?.result;
}

/** Siparişlerim okuyucusu — enjekte edilir (müşteri eklentisiyle aynı seçiciler). */
function parseOrdersInPage() {
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const textLines = (el) => {
    if (!el) return [];
    const out = [];
    let buf = "";
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) buf += n.textContent;
        else if (n.tagName === "BR") { out.push(buf); buf = ""; }
        else walk(n);
      }
    };
    walk(el);
    out.push(buf);
    return out.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  };
  const asinFrom = (href) => {
    const m = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(href || "");
    return m ? m[1].toUpperCase() : null;
  };
  const STATUS_RE = /^(delivered|arriving|arrives|shipped|out for delivery|now arriving|running late|delayed|refunded|return|cancell?ed)\b/i;
  const cards = [...document.querySelectorAll(".order-header")].map((h) => h.closest(".a-box-group") || h.parentElement).filter(Boolean);
  const orders = [];
  for (const card of cards) {
    const labelled = (name) => {
      for (const li of card.querySelectorAll(".order-header__header-list-item")) {
        if (clean(li.querySelector(".a-text-caps")?.textContent).toLowerCase() === name.toLowerCase()) {
          const rows = [...li.querySelectorAll(".a-row")];
          return clean(rows[rows.length - 1]?.textContent);
        }
      }
      return null;
    };
    const amazonOrderId = clean(card.querySelector('.yohtmlc-order-id span[dir="ltr"]')?.textContent);
    if (!/^\d{3}-\d{7}-\d{7}$/.test(amazonOrderId)) continue;
    const preload = card.querySelector(".a-popover-preload");
    const addressLines = preload
      ? [...preload.querySelectorAll("h5, .a-row")].filter((el) => !el.querySelector("h5, .a-row")).flatMap((el) => textLines(el))
      : [];
    const shipToName = clean(card.querySelector(".yohtmlc-recipient .a-popover-trigger")?.textContent) || addressLines[0] || null;
    const trackingUrls = [...new Set(
      [...card.querySelectorAll('a[href*="/gp/your-account/ship-track"], a[href*="/progress-tracker/package"]')]
        .map((a) => a.getAttribute("href")).filter(Boolean).map((h) => new URL(h, location.origin).href)
    )];
    let deliveryStatus = null;
    for (const el of card.querySelectorAll("span, div, h3, h4")) {
      if (el.children.length > 1) continue;
      const t = clean(el.textContent);
      if (!t || t.length > 60 || !STATUS_RE.test(t)) continue;
      if (/^delivered/i.test(t)) { deliveryStatus = t; break; }
      if (!deliveryStatus) deliveryStatus = t;
    }
    const asins = [];
    for (const box of card.querySelectorAll(".item-box")) {
      const link = box.querySelector(".yohtmlc-product-title a") || box.querySelector(".product-image a");
      const a = asinFrom(link?.getAttribute("href"));
      if (a && !asins.includes(a)) asins.push(a);
    }
    orders.push({
      amazonOrderId,
      orderedAt: labelled("Order placed"),
      shipToName,
      addressLines: addressLines.slice(0, 12),
      trackingUrls: trackingUrls.slice(0, 10),
      delivered: Boolean(deliveryStatus && /^delivered/i.test(deliveryStatus)),
      cancelled: Boolean(
        (deliveryStatus && /^cancell?ed\b/i.test(deliveryStatus)) ||
        /\border (?:was |has been )?cancell?ed\b/i.test(clean(card.textContent).slice(0, 400))
      ),
      asins: asins.slice(0, 30),
    });
  }
  return { orders };
}

/** Takip sayfası okuyucusu — enjekte edilir. */
function readTrackingInPage() {
  const text = document.body ? document.body.innerText : "";
  const m = text.match(/(?:tracking id|tracking number)[:\s#]*([A-Z0-9-]{8,40})/i);
  if (!m) return { found: false };
  const c = text.match(/(?:shipped with|delivered by|carrier)[:\s]+([A-Za-z][A-Za-z .]{1,30})/i);
  return { found: true, trackingNumber: m[1], carrier: c ? c[1].trim() : "" };
}

async function readInTempTab(url, func) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTabLoad(tab.id);
    return await execInTab(tab.id, func);
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// ── Teslim fotoğrafı ──────────────────────────────────────────────────────────
// Amazon'da "teslim edildi" görünen siparişin takip sayfasında kargocunun kapıda
// çektiği fotoğraf aranır ve JPEG olarak sunucuya gider. "Paket gelmedi" diyen
// alıcıya sunucu bunu eBay mesajıyla yollar. Amazon'un görsel adresi süreli
// olduğu için adres değil, dosyanın kendisi gönderilir.

/** Takip sayfasında teslim fotoğrafını bulur — enjekte edilir (kendi içinde tam). */
async function readDeliveryPhotoInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (document.body && document.body.innerText) || "";
  const deliveredLine = (text.match(/^[ \t]*Delivered[ \t]+\S[^\n]{0,60}/m) || [])[0] || null;
  const place = (text.match(/^[^\n]*\b(left|handed|delivered)\b[^\n]{0,80}\b(door|porch|mailbox|mail ?room|resident|garage|front desk|reception|locker|doorstep|patio|leasing office|stoop|steps)\b[^\n]{0,40}$/im) || [])[0] || null;
  const KEY = /photo.?on.?delivery|delivery.?photo|proof.?of.?delivery|photo of (the |your )?(package|delivery)|package photo/i;

  const srcOf = (el) => {
    if (el.tagName === "IMG") {
      // Amazon tembel yükleyicisi: arka plan sekmesinde gerçek adres data-src'de
      const lazy = el.getAttribute("data-src") || el.getAttribute("data-a-hires") || "";
      const cur = el.currentSrc || el.src || "";
      return lazy && (!cur || /pixel\.gif|transparent|data:image\/gif/i.test(cur)) ? lazy : cur || lazy;
    }
    const bg = getComputedStyle(el).backgroundImage || "";
    return (bg.match(/url\(["']?([^"')]+)/) || [])[1] || "";
  };
  const contextOf = (el) => {
    let s = [el.alt, el.title, el.getAttribute("aria-label"), el.id, typeof el.className === "string" ? el.className : ""].join(" ");
    let p = el.parentElement;
    for (let i = 0; i < 5 && p; i++, p = p.parentElement) {
      s += " " + (p.id || "") + " " + (typeof p.className === "string" ? p.className : "") + " " + (p.getAttribute("aria-label") || "");
    }
    return s.replace(/\s+/g, " ");
  };
  const scan = () => {
    const out = [];
    for (const el of [...document.querySelectorAll("img"), ...document.querySelectorAll('[style*="background-image"]')]) {
      const src = srcOf(el);
      if (!src || !/^(https?:|data:image|blob:)/.test(src)) continue;
      if (/\/images\/I\/|sprite|transparent|pixel\.gif|\/icons?\//i.test(src)) continue; // ürün görseli / simge
      const ctx = contextOf(el);
      const w = el.naturalWidth || el.clientWidth || 0;
      const h = el.naturalHeight || el.clientHeight || 0;
      let score = 0;
      if (el.classList && [...el.classList].some((c) => /^photo-on-delivery-img/.test(c))) score += 6;
      if (KEY.test(ctx) || KEY.test(src)) score += 5;
      else if (/photo/i.test(ctx)) score += 2;
      if (/deliver/i.test(ctx)) score += 1;
      if (w >= 200 && h >= 150) score += 2;
      else if (w > 0 && w < 80) score -= 3;
      out.push({ el, src, score });
    }
    return out.sort((a, b) => b.score - a.score);
  };

  if (!deliveredLine) return { delivered: false };
  let cands = scan();
  if (!cands.length || cands[0].score < 5) {
    // Fotoğraf bir düğmenin arkasında olabilir ("See photo"); başka sayfaya giden bağlantıya basılmaz
    const toggle = [...document.querySelectorAll('a, button, [role="button"], span.a-button-text')]
      .filter((el) => /photo/i.test(el.innerText || "") && (el.innerText || "").trim().length < 50)
      .filter((el) => { const a = el.closest("a[href]"); const h = a ? a.getAttribute("href") || "" : ""; return !a || h === "#" || /^javascript:/i.test(h); })
      .find((el, _i, all) => !all.some((o) => o !== el && el.contains(o)));
    if (toggle) {
      try { toggle.click(); } catch { /* geç */ }
      await sleep(2500);
      cands = scan();
    }
  }
  const best = cands[0] && cands[0].score >= 5 ? cands[0] : null;
  if (!best) return { delivered: true, deliveredLine, location: place, image: null, src: null };

  if (best.el.tagName === "IMG" && !best.el.complete) {
    await Promise.race([new Promise((r) => { best.el.onload = r; best.el.onerror = r; }), sleep(4000)]);
  }
  const draw = (source, w, h) => {
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  };
  let image = null;
  try {
    const same = new URL(best.src, location.href).origin === window.location.origin;
    const r = await fetch(best.src, { credentials: same ? "include" : "omit" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const bmp = await createImageBitmap(await r.blob());
    image = draw(bmp, bmp.width, bmp.height);
  } catch {
    try {
      if (best.el.tagName === "IMG" && best.el.naturalWidth) image = draw(best.el, best.el.naturalWidth, best.el.naturalHeight);
    } catch { /* tuval kirli (CORS) — arka plan indirir */ }
  }
  return {
    delivered: true,
    deliveredLine: deliveredLine.trim().slice(0, 120),
    location: place ? place.trim().slice(0, 160) : null,
    image,
    src: !image && /^https:/.test(best.src) ? best.src : null,
  };
}

/** Sayfanın okuyamadığı görseli eklenti izniyle indirir, küçültüp JPEG yapar. */
async function fetchAsJpegDataUrl(src) {
  const r = await fetch(src, { credentials: "include" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const blob = await r.blob();
  if (!/^image\//.test(blob.type)) throw new Error("görsel değil");
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const buf = new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality: 0.85 })).arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return "data:image/jpeg;base64," + btoa(bin);
}

/** Fotoğraf görevlerini işler; bir görevin hatası diğerlerini durdurmaz. */
async function runPhotoTasks(tasks, ordersPath, log) {
  let saved = 0;
  for (const t of tasks || []) {
    try {
      const read = await readInTempTab(t.trackingUrl, readDeliveryPhotoInPage);
      if (!read || !read.delivered) continue; // henüz teslim değil — sonraki turda
      let image = read.image;
      if (!image && read.src) image = await fetchAsJpegDataUrl(read.src).catch(() => null);
      if (!image) {
        await api(`${ordersPath}/${t.orderId}`, "POST", { action: "delivery_photo_miss" });
        continue;
      }
      await api(`${ordersPath}/${t.orderId}`, "POST", {
        action: "delivery_photo",
        image,
        deliveredLine: read.deliveredLine || null,
        location: read.location || null,
      });
      saved++;
      await log(`Teslim fotoğrafı kaydedildi (${t.amazonOrderId})`);
    } catch (err) {
      await log(`Teslim fotoğrafı alınamadı (${t.amazonOrderId}): ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
    }
  }
  return saved;
}

async function readOrderHistory(base) {
  const tab = await chrome.tabs.create({ url: `${base}${ORDERS_PATH}`, active: false });
  try {
    await waitForTabLoad(tab.id);
    const seen = new Set();
    const orders = [];
    for (let page = 0; page < SCAN_MAX_PAGES; page++) {
      if (page > 0) {
        await chrome.tabs.update(tab.id, { url: `${base}${ORDERS_PATH}&startIndex=${page * SCAN_PAGE_SIZE}` });
        await waitForTabLoad(tab.id);
      }
      const list = (await execInTab(tab.id, parseOrdersInPage))?.orders ?? [];
      const fresh = list.filter((o) => !seen.has(o.amazonOrderId));
      if (!fresh.length) break;
      for (const o of fresh) { seen.add(o.amazonOrderId); orders.push(o); }
      if (list.length < SCAN_PAGE_SIZE) break;
    }
    return orders;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/** Bir sitenin (US/UK) "Siparişlerim" taraması → takip + teslim fotoğrafı görevleri. */
async function scanMarket(market) {
  const orders = await readOrderHistory(DOMAINS[market]);
  const result = await api("/api/order-bot/scan", "POST", { orders: orders.slice(0, 80), market });
  let sent = 0;
  for (const t of result.trackingTasks || []) {
    try {
      const tr = await readInTempTab(t.trackingUrl, readTrackingInPage);
      if (!tr?.found) continue; // henüz kargoya verilmemiş
      await api(`/api/order-bot/orders/${t.orderId}`, "POST", {
        action: "tracking",
        trackingNumber: tr.trackingNumber,
        carrier: tr.carrier || "",
      });
      sent++;
      await addLog(`Takip eBay'e yüklendi (${market}): ${tr.trackingNumber}`);
    } catch (err) {
      await addLog(`Takip hatası (${t.amazonOrderId}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const photos = await runPhotoTasks(result.photoTasks, "/api/order-bot/orders", addLog);
  return { scanned: orders.length, recovered: result.recovered ?? 0, trackingSent: sent, photosSaved: photos };
}

async function runScan(trigger) {
  if (scanning) return { ok: false, error: "Tarama zaten sürüyor" };
  const s = await getSettings();
  if (!s.token) return { ok: false, error: "Bot anahtarı girilmemiş" };
  const market = G.parseMarket(s.market);
  if (!market) return { ok: false, error: "Bot ülkesi seçilmemiş" };
  scanning = true;
  try {
    const total = { scanned: 0, recovered: 0, trackingSent: 0, photosSaved: 0 };
    const errors = [];
    // Yalnız KENDİ ülkesinin Siparişlerim'i taranır
    try {
      const r = await scanMarket(market);
      for (const k of Object.keys(total)) total[k] += r[k] || 0;
    } catch (err) {
      errors.push(`${market}: ${err instanceof Error ? err.message : String(err)}`);
    }
    const summary = { at: new Date().toISOString(), trigger, ...total, ...(errors.length ? { error: errors.join(" · ") } : {}) };
    await chrome.storage.local.set({ [SCAN_KEY]: summary });
    if (errors.length) await addLog(`Tarama hatası: ${errors.join(" · ")}`);
    return { ok: errors.length === 0, ...summary };
  } finally {
    scanning = false;
  }
}

// ── Kayıp sipariş avı ─────────────────────────────────────────────────────────
// "Siparişlerim" yalnız son siparişleri gösterir; takibi 3 günü geçen siparişler
// tek tek SİPARİŞ DETAY sayfasından aranır. CAPTCHA'ya dokunulmaz (görülürse tur durur).

/** Sipariş detay sayfası okuyucusu — enjekte edilir (kendi içinde tam). */
async function readOrderDetailInPage(orderId) {
  for (let i = 0; i < 8 && !(document.body?.innerText || "").includes(orderId); i++) {
    await new Promise((r) => setTimeout(r, 500));
  }
  const text = document.body?.innerText || "";
  if (document.querySelector('form[action*="validateCaptcha"], #captchacharacters')) return { captcha: true };
  if (/\/ap\/signin/.test(location.pathname)) return { signedOut: true };
  const found = text.includes(orderId);
  const trackingUrls = [
    ...new Set(
      [...document.querySelectorAll('a[href*="/gp/your-account/ship-track"], a[href*="/progress-tracker/package"]')]
        .map((a) => a.getAttribute("href"))
        .filter(Boolean)
        .map((h) => new URL(h, location.origin).href)
    ),
  ];
  const cancelled = /\b(?:this order (?:has been|was) cancell?ed|order cancell?ed|cancell?ed)\b/i.test(text.slice(0, 3000));
  return { found, trackingUrls: trackingUrls.slice(0, 5), cancelled };
}

async function readDetail(url, orderId) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTabLoad(tab.id);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readOrderDetailInPage, args: [orderId] });
    return res?.result || null;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function runHunt(trigger) {
  const s = await getSettings();
  if (!s.token) return { ok: false, error: "Bot anahtarı girilmemiş" };
  const market = G.parseMarket(s.market);
  if (!market) return { ok: false, error: "Bot ülkesi seçilmemiş" };
  const out = { at: new Date().toISOString(), trigger, searched: 0, found: 0, missing: 0 };
  // Yalnız KENDİ ülkesinin kayıp siparişleri aranır
  const { tasks } = await api(`/api/order-bot/hunt?market=${market}`);
  for (const t of tasks || []) {
    out.searched++;
    const report = (outcome, detail) =>
      api(`/api/order-bot/orders/${t.orderId}`, "POST", { action: "hunt", outcome, detail: detail || null }).catch(() => {});
    try {
      const d = await readDetail(`${DOMAINS[market]}/gp/your-account/order-details?orderID=${encodeURIComponent(t.amazonOrderId)}`, t.amazonOrderId);
      if (!d) { await report("error", "sayfa okunamadı"); continue; }
      if (d.captcha) { await addLog("Kayıp avı durdu: Amazon CAPTCHA gösterdi (elle çözülmeli)"); out.error = "captcha"; return out; }
      if (d.signedOut) { await addLog(`Kayıp avı: ${market} Amazon hesabında oturum kapalı`); out.error = "signed_out"; break; }
      if (!d.found) { out.missing++; await report("missing"); continue; }
      if (d.cancelled) { await report("cancelled"); continue; }
      let tracked = false;
      for (const url of d.trackingUrls) {
        const tr = await readInTempTab(url, readTrackingInPage).catch(() => null);
        if (!tr?.found) continue;
        await api(`/api/order-bot/orders/${t.orderId}`, "POST", { action: "tracking", trackingNumber: tr.trackingNumber, carrier: tr.carrier || "" });
        tracked = true;
        break;
      }
      if (tracked) { out.found++; await report("found"); await addLog(`Kayıp sipariş bulundu, takip yüklendi: ${t.amazonOrderId}`); }
      else await report("no_tracking_yet");
    } catch (err) {
      await report("error", err instanceof Error ? err.message : String(err));
    }
    await new Promise((r) => setTimeout(r, 1500)); // Amazon'u yormamak için
  }
  await chrome.storage.local.set({ [HUNT_KEY]: out });
  return { ok: true, ...out };
}

// ── Zamanlayıcılar ─────────────────────────────────────────────────────────────
function ensureAlarms() {
  chrome.alarms.create(TICK_ALARM, { periodInMinutes: TICK_MIN, delayInMinutes: 1 });
  chrome.alarms.create(SCAN_ALARM, { periodInMinutes: SCAN_MIN, delayInMinutes: 3 });
  chrome.alarms.create(HUNT_ALARM, { periodInMinutes: HUNT_MIN, delayInMinutes: 30 });
}
chrome.runtime.onInstalled.addListener(ensureAlarms);
chrome.runtime.onStartup.addListener(ensureAlarms);

chrome.alarms.onAlarm.addListener((alarm) => {
  const run = alarm.name === TICK_ALARM ? tick
    : alarm.name === SCAN_ALARM ? async () => { if ((await getSettings()).enabled) await runScan("alarm"); }
    : alarm.name === HUNT_ALARM ? async () => { if ((await getSettings()).enabled && !(await getTask())) await runHunt("alarm"); }
    : null;
  if (!run) return;
  run().catch((err) => addLog(`Hata: ${err instanceof Error ? err.message : String(err)}`));
});

// Görev sekmesi kapanırsa (VDS'te biri kapattıysa) görev düşer
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const task = await getTask();
  if (task && task.tabId === tabId) await finishTask({ ok: false, error: "Sipariş sekmesi kapatıldı" });
});

// ── Mesajlar (popup + içerik betiği) ──────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const mine = async () => {
      const t = await getTask();
      return t && sender.tab && t.tabId === sender.tab.id ? t : null;
    };
    switch (msg.action) {
      case "BOT_GET_TASK":
        return { ok: true, task: await mine() };
      case "BOT_UPDATE_TASK": {
        const t = await mine();
        if (!t) return { ok: false, error: "görev yok" }; // kayıt yazılamadıysa içerik betiği "Siparişi ver"e BASMAZ
        await setTask({ ...t, ...msg.patch });
        return { ok: true };
      }
      case "BOT_LOCK_CHECKOUT": {
        // Ödeme sayfası aynı anda hem sayfada hem iframe'de çalışabilir: yalnız BİR kopya devam eder.
        // Bellekteki kilit senkron alınır (iki mesaj aynı anda gelse biri kazanır); görevdeki işaret SW yeniden başlasa da korur.
        const t = await mine();
        if (!t) return { ok: false, error: "görev yok" };
        if (t.checkoutLocked || !checkoutLock.tryAcquire(`${t.orderId}:${t.startedAt}`)) return { ok: true, acquired: false };
        await setTask({ ...t, checkoutLocked: true });
        return { ok: true, acquired: true };
      }
      case "BOT_CHARGE": {
        const t = await mine();
        if (!t) return { ok: false, error: "görev yok" };
        const r = await api(`/api/order-bot/orders/${t.orderId}`, "POST", {
          action: "charge",
          totalLocal: msg.totalLocal,
          zipUsed: msg.zipUsed || null,
        }, t.market);
        return { ok: true, allow: Boolean(r.allow), reason: r.reason || null, chargeUsd: r.chargeUsd ?? null };
      }
      case "BOT_FINISH_TASK": {
        if (await mine()) await finishTask(msg.result);
        return { ok: true };
      }
      case "BOT_STATE": {
        const d = await chrome.storage.local.get([LOG_KEY, SCAN_KEY, HUNT_KEY]);
        return { ok: true, task: await getTask(), log: d[LOG_KEY] || [], lastScan: d[SCAN_KEY] || null, lastHunt: d[HUNT_KEY] || null, scanning };
      }
      case "BOT_SCAN_NOW":
        return await runScan("manual");
      case "BOT_HUNT_NOW":
        return await runHunt("manual");
      case "BOT_TICK_NOW":
        await tick();
        return { ok: true };
      default:
        return { ok: false, error: "bilinmeyen işlem" };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});
