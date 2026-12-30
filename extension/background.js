// Lean Automation — arka plan service worker
//  1) Seçili ASIN sayısını rozet olarak gösterir (ASIN Grabber)
//  2) KENDİN GÖNDER: eBay siparişini kullanıcının KENDİ Amazon hesabıyla verir
//     ("Siparişi Lean göndersin" açıksa kilitli: 🔒 Lean gönderecek)
//     adres ekle (varsayılan yap) → ürün sayfası "Şimdi Al" → ödeme sayfası (adres
//     doğrulama, istenirse son onay) → sipariş no'yu panele bildir.
//  3) TAKİP: verilen siparişlerin Amazon takip numarasını okuyup eBay'e yükletir.
//  4) ZAMANLAYICI (0.6.0): chrome.alarms ile 15 dk'da bir yeni sipariş kontrolü
//     (masaüstü bildirimi; "oto başlat" açıksa siparişi kendisi hazırlar) ve
//     6 saatte bir takip taraması, günde bir kayıp sipariş avı.
//     MV3 service worker uyur; setInterval değil alarm.
//
// Panel API çağrıları YALNIZ buradan yapılır (content script'ler sayfanın CORS'una
// takılır). Anahtar chrome.storage.local'da durur, hiçbir sayfaya verilmez.

const STORAGE_KEY = "la_selected_asins";
const SETTINGS_KEY = "la_settings";
const TASK_KEY = "la_task"; // aktif görev (tek seferde bir sipariş/takip)
const SCAN_KEY = "la_last_scan"; // son Amazon taraması özeti (popup gösterir)

const DEFAULT_SETTINGS = {
  apiBase: "https://leanautomation.pro",
  token: "",
  autoPlace: false, // son onay ("Place your order") otomatik mi
  autoStart: false, // yeni siparişi kendiliğinden hazırla (arka plan sekmesinde)
};

const ORDER_ALARM = "la_orders";
const TRACK_ALARM = "la_track";
const ORDER_PERIOD_MIN = 15;
const TRACK_PERIOD_MIN = 6 * 60;
const DEVICE_KEY = "la_device_key";
const SEEN_KEY = "la_seen_orders"; // bildirimi gitmiş sipariş id'leri
const SEEN_CAP = 300;
// Kilit süresi: sipariş sekmesi son onayda unutulursa eklenti sonsuza kadar
// kilitli kalmasın. Sipariş görevinin süresi dolunca YALNIZ yerel kilit kalkar,
// panele "başarısız" yazılmaz — kullanıcı o sekmede sonradan onaylamış olabilir;
// "failed" yazmak siparişi yeniden "Siparişi ver"e açar ve ÇİFT ALIM riski doğar.
const STALE_ORDER_MS = 20 * 60_000;
const SCAN_COOLDOWN_MS = 60_000; // üst üste basmaya karşı (Amazon'a otomat gibi görünmeyelim)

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

/** Bu Chrome'daki Amazon hesabı. Ayarlarda ad yoksa hiç gönderilmez. */
async function getDevice() {
  const name = String((await getSettings()).deviceName || "").trim().slice(0, 60);
  if (!name) return undefined;
  let key = (await chrome.storage.local.get(DEVICE_KEY))[DEVICE_KEY];
  if (!key) {
    key = crypto.randomUUID();
    await chrome.storage.local.set({ [DEVICE_KEY]: key });
  }
  return { key, name };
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

/** Süresi dolmuş görevi temizler; canlı görev yoksa null döner. */
async function getLiveTask() {
  const task = await getTask();
  if (!task) return null;
  const age = Date.now() - (task.startedAt || 0);
  if (task.kind === "order" && age > STALE_ORDER_MS) {
    await setTask(null);
    await addLog("Sipariş sekmesi 20 dk'dır bekliyordu, kilit kaldırıldı — panelden siparişi kontrol et");
    return null;
  }
  return task;
}

async function startOrder(order, { background = false } = {}) {
  const active = await getLiveTask();
  if (active) throw new Error("Önce açık olan sipariş işlemini bitir");
  if (!order?.product?.asin) throw new Error("Ürün ASIN'i yok");
  if (!order.shipTo?.name || !order.shipTo?.line1 || !order.shipTo?.zip) {
    throw new Error("Alıcı adresi eksik — panelde siparişi kontrol et");
  }
  await api(`/api/extension/orders/${order.id}`, "POST", { action: "claim" });
  const base = amazonBase(order.product.amazonMarket);
  const tab = await chrome.tabs.create({ url: `${base}/a/addresses/add?ref=la_autoorder`, active: !background });
  await setTask({
    kind: "order",
    step: "address",
    tabId: tab.id,
    orderId: order.id,
    asin: order.product.asin,
    base,
    shipTo: order.shipTo,
    store: order.store || "",
    startedAt: Date.now(),
  });
}

async function finishTask(result) {
  const task = await getTask();
  if (!task) return;
  try {
    if (task.kind === "order") {
      if (result.ok) {
        await api(`/api/extension/orders/${task.orderId}`, "POST", { action: "placed", amazonOrderId: result.amazonOrderId, device: await getDevice() });
      } else {
        await api(`/api/extension/orders/${task.orderId}`, "POST", { action: "failed", error: String(result.error || "bilinmeyen hata").slice(0, 300) });
      }
    }
  } finally {
    await setTask(null);
    await notify(task, result);
    if (task.kind === "order" && (await getSettings()).autoStart) {
      await maybeAutoStart().catch(() => {});
    }
  }
}

async function addLog(text) {
  const d = await chrome.storage.local.get("la_log");
  const log = Array.isArray(d.la_log) ? d.la_log : [];
  log.unshift({ at: Date.now(), text });
  await chrome.storage.local.set({ la_log: log.slice(0, 20) });
}

/**
 * Masaüstü bildirimi. Eski Chrome'larda notifications.create söz döndürmüyor;
 * dönen değere .catch zincirlemek satırı patlatır — yan iş asıl işi durdurmasın.
 */
function toast(id, title, message) {
  try {
    const r = chrome.notifications.create(id, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title,
      message: String(message).slice(0, 200),
      priority: 1,
    });
    if (r && typeof r.then === "function") r.then(() => {}, () => {});
  } catch {
    /* bildirim gösterilemedi — önemli değil */
  }
}

async function notify(task, result) {
  const text = result.ok ? `Sipariş verildi: ${result.amazonOrderId}` : `Sipariş verilemedi: ${result.error}`;
  await addLog(text);
  toast(`la-done-${task.orderId}`, result.ok ? "Amazon siparişi verildi" : "Sipariş tamamlanamadı", text);
}

// ── Amazon taraması: "Siparişlerim" → eşleştirme → takip ─────────────────────
// Sabit (pinned) "Siparişlerim" sekmesi okunur, sunucu eBay siparişleriyle
// eşleştirir (elle verilen siparişler dahil), dönen takip sayfaları arka plan
// sekmesinde açılıp takip no okunur ve eBay'e yüklenir. Sipariş görevinden
// bağımsızdır: tarama sürerken sipariş verilebilir.
const ORDERS_PATH = "/gp/css/order-history?timeFilter=months-3";
const SCAN_MAX_PAGES = 5;
const SCAN_PAGE_SIZE = 10;
let scanning = false;
let scanStep = "";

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
      setTimeout(resolve, 1200); // Amazon bazı alanları yüklemeden sonra dolduruyor
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function execInTab(tabId, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return res?.result;
}

async function ensureOrdersTab(base) {
  const [existing] = await chrome.tabs.query({ url: `${base}/gp/css/order-history*` });
  if (existing) {
    if (!existing.pinned) await chrome.tabs.update(existing.id, { pinned: true });
    await chrome.tabs.reload(existing.id); // günlerdir açık sekme bayat olur
    await waitForTabLoad(existing.id);
    return existing.id;
  }
  const tab = await chrome.tabs.create({ url: `${base}${ORDERS_PATH}`, pinned: true, index: 0, active: false });
  await waitForTabLoad(tab.id);
  return tab.id;
}

/**
 * Amazon "Siparişlerim" okuyucusu — sekmeye ENJEKTE edilir, kendi kendine yeter.
 * Seçiciler gerçek sayfada ölçülmüş yapıya göre (ListFlow okuyucusundan uyarlandı,
 * sahibinin izniyle). Amazon düzeni değişirse burası güncellenir.
 */
function parseOrdersInPage() {
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  // <br> satır sonu sayılır: düz textContent "RD N<br>AMITYVILLE" satırlarını yapıştırır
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

  const cards = [...document.querySelectorAll(".order-header")]
    .map((h) => h.closest(".a-box-group") || h.parentElement)
    .filter(Boolean);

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

    // Bir sipariş birden çok pakete bölünebilir; iki takip adresi biçimi var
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

    // Kart başlığındaki toplam ("$1,234.56" / "£12.34"); okunamazsa gönderilmez
    const money = /[$£]\s?([\d,]+\.\d{2})/.exec(labelled("Total") || "");
    const total = money ? Number(money[1].replace(/,/g, "")) : 0;

    orders.push({
      ...(total > 0 ? { total } : {}),
      amazonOrderId,
      orderedAt: labelled("Order placed"),
      shipToName,
      addressLines: addressLines.slice(0, 12),
      trackingUrls: trackingUrls.slice(0, 10),
      delivered: Boolean(deliveryStatus && /^delivered/i.test(deliveryStatus)),
      // İptal: Amazon'un kendi durum satırı ya da açık "order cancelled" cümlesi
      cancelled: Boolean(
        (deliveryStatus && /^cancell?ed\b/i.test(deliveryStatus)) ||
        /\border (?:was |has been )?cancell?ed\b/i.test(clean(card.textContent).slice(0, 400))
      ),
      asins: asins.slice(0, 30),
    });
  }
  return { orders };
}

/** Takip sayfası okuyucusu — enjekte edilir. Takip no + kargo firması + teslim durumu. */
function readTrackingInPage() {
  const text = document.body ? document.body.innerText : "";
  const m = text.match(/(?:tracking id|tracking number|sendungsnummer|tracking-id|sendungs-id)[:\s#]*([A-Z0-9-]{8,40})/i);
  if (!m) return { found: false };
  const number = m[1];
  const c = text.match(/(?:shipped with|delivered by|carrier|zustellung durch|versand mit)[:\s]+([A-Za-z][A-Za-z .]{1,30})/i);
  let carrier = c ? c[1].trim() : null;
  if (!carrier) {
    if (/^TBA/i.test(number)) carrier = "Amazon";
    else if (/^1Z/i.test(number)) carrier = "UPS";
    else if (/^9[2-5]\d{18,24}$/.test(number)) carrier = "USPS";
    else if (/^\d{12}$|^\d{15}$/.test(number)) carrier = "FedEx";
    else carrier = "USPS";
  }
  return { found: true, trackingNumber: number, carrier, ...(/^TBA/i.test(number) ? { html: document.documentElement.outerHTML } : {}) };
}

/** Takip HTML'ini CAPTCHA veya giriş sayfasından almaz. */
function readTrackingHtmlInPage() {
  if (document.querySelector('form[action*="validateCaptcha"], #captchacharacters') || /\/ap\/signin/.test(location.pathname)) return null;
  return document.documentElement.outerHTML;
}

function trackingBody(tr, url) {
  return {
    action: "tracking",
    trackingNumber: tr.trackingNumber,
    carrier: tr.carrier,
    ...(tr.html ? { trackingUrl: url, html: tr.html } : {}),
  };
}

async function readInTempTab(url, func) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTabLoad(tab.id);
    return await execInTab(tab.id, func);
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {}); // hata olsa da sekme birikmesin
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

async function scanMarket(base) {
  const tabId = await ensureOrdersTab(base);
  const seen = new Set();
  const orders = [];
  let pages = 0;
  for (let page = 0; page < SCAN_MAX_PAGES; page++) {
    if (page > 0) {
      scanStep = `${page + 1}. sayfa okunuyor…`;
      await chrome.tabs.update(tabId, { url: `${base}${ORDERS_PATH}&startIndex=${page * SCAN_PAGE_SIZE}` });
      await waitForTabLoad(tabId);
    }
    const read = await execInTab(tabId, parseOrdersInPage);
    pages++;
    const list = read?.orders ?? [];
    // Yeni sipariş gelmediyse dur — Amazon startIndex'i yok sayarsa aynı sayfa döner
    const fresh = list.filter((o) => !seen.has(o.amazonOrderId));
    if (!fresh.length) break;
    for (const o of fresh) { seen.add(o.amazonOrderId); orders.push(o); }
    if (list.length < SCAN_PAGE_SIZE) break;
  }
  // Sabit sekme ilk sayfaya dönsün: boş bir sayfada kalırsa "siparişlerim kayboldu" sanılıyor
  if (pages > 1) {
    await chrome.tabs.update(tabId, { url: `${base}${ORDERS_PATH}` }).catch(() => {});
  }
  return orders;
}

async function runScan(trigger) {
  if (scanning) return { ok: false, error: "Tarama zaten sürüyor" };
  if (!(await hasToken())) return { ok: false, error: "Önce eklenti anahtarını gir (Panel → Eklenti)" };
  const d = await chrome.storage.local.get(SCAN_KEY);
  const last = d[SCAN_KEY];
  if (last?.at && Date.now() - Date.parse(last.at) < SCAN_COOLDOWN_MS) {
    return { ok: false, error: "Az önce tarandı — 1 dakika sonra tekrar dene" };
  }

  scanning = true;
  scanStep = "Başlıyor…";
  try {
    if (trigger === "manual") toast("la-scan-start", "Amazon taraması başladı", "Siparişlerim okunuyor; sekmeler kendiliğinden açılıp kapanacak.");
    const { data } = await api("/api/extension/orders");
    const markets = [...new Set((data || []).map((o) => amazonBase(o.product?.amazonMarket)))];
    if (!markets.length) markets.push(amazonBase("US"));

    const orders = [];
    for (const base of markets) {
      scanStep = `${new URL(base).hostname} siparişleri okunuyor…`;
      orders.push(...(await scanMarket(base)));
    }

    scanStep = `${orders.length} Amazon siparişi eşleştiriliyor…`;
    const result = await api("/api/extension/scan", "POST", {
      orders: orders.slice(0, 80),
      version: chrome.runtime.getManifest().version,
      device: await getDevice(),
    });

    const tasks = result.trackingTasks || [];
    let sent = 0;
    const failed = [];
    for (const [i, t] of tasks.entries()) {
      scanStep = `Takip ${i + 1}/${tasks.length} okunuyor…`;
      try {
        const tr = await readInTempTab(t.trackingUrl, readTrackingInPage);
        if (!tr?.found) continue; // henüz kargoya verilmemiş — sonraki turda
        await api(`/api/extension/orders/${t.orderId}`, "POST", trackingBody(tr, t.trackingUrl));
        sent++;
        await addLog(`Takip yüklendi: ${tr.carrier} ${tr.trackingNumber}`);
      } catch (err) {
        // Bir takip düşerse tur durmaz
        failed.push(`${t.amazonOrderId}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 160));
      }
    }

    let trackingRefreshed = 0;
    for (const t of result.refreshTasks || []) {
      scanStep = `Takip sayfası yenileniyor: ${t.amazonOrderId}…`;
      try {
        const html = await readInTempTab(t.trackingUrl, readTrackingHtmlInPage);
        if (!html) continue;
        await api(`/api/extension/orders/${t.orderId}`, "POST", { action: "tracking_page", trackingUrl: t.trackingUrl, html });
        trackingRefreshed++;
      } catch (err) {
        failed.push(`${t.amazonOrderId}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 160));
      }
    }

    const summary = {
      at: new Date().toISOString(),
      trigger,
      scanned: orders.length,
      matched: result.matched ?? 0,
      linked: result.linked ?? 0,
      ambiguous: (result.ambiguous || []).length,
      trackingSent: sent,
      trackingRefreshed,
      photosSaved: await runPhotoTasks(result.photoTasks, "/api/extension/orders", addLog),
      failed: failed.slice(0, 5),
    };
    await chrome.storage.local.set({ [SCAN_KEY]: summary });
    if (trigger === "manual" || sent > 0 || summary.linked > 0) {
      toast("la-scan-done", "Amazon taraması bitti",
        `${summary.scanned} sipariş okundu · ${summary.matched} eşleşti · ${sent} takip eBay'e yüklendi` +
        (failed.length ? ` · ${failed.length} hata` : ""));
    }
    return { ok: true, ...summary };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await chrome.storage.local.set({ [SCAN_KEY]: { at: new Date().toISOString(), trigger, error: error.slice(0, 200) } });
    toast("la-scan-fail", "Amazon taraması tamamlanamadı", error);
    return { ok: false, error };
  } finally {
    scanning = false;
    scanStep = "";
  }
}


// ── Kayıp sipariş avı (günde bir) ─────────────────────────────────────────────
// "Siparişlerim" yalnız son siparişleri gösterir; takibi 3 günü geçmiş siparişler
// tek tek Amazon SİPARİŞ DETAY sayfasından aranır. Bulunamazsa sunucu satıcıya ve
// Lean'e acil uyarı atar. CAPTCHA'ya dokunulmaz — görülürse tur durur.
const HUNT_ALARM = "la_hunt";
const HUNT_PERIOD_MIN = 24 * 60;
const HUNT_KEY = "la_last_hunt";
const HUNT_GAP_MS = 2500; // Amazon'u yormamak için siparişler arası bekleme
let hunting = false;

/** Sipariş detay sayfası okuyucusu — enjekte edilir (kendi içinde tam). */
async function readOrderDetailInPage(orderId) {
  for (let i = 0; i < 8 && !((document.body && document.body.innerText) || "").includes(orderId); i++) {
    await new Promise((r) => setTimeout(r, 500));
  }
  const text = (document.body && document.body.innerText) || "";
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
  const cancelled = /\b(?:this order (?:has been|was) cancell?ed|order cancell?ed)\b/i.test(text.slice(0, 3000));
  return { found, trackingUrls: trackingUrls.slice(0, 5), cancelled };
}

async function readDetail(url, orderId) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTabLoad(tab.id);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readOrderDetailInPage, args: [orderId] });
    return (res && res.result) || null;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/** Tek siparişi arar; "captcha" / "signed_out" dönerse tur durur. */
async function huntOne(t) {
  const report = (outcome, detail) =>
    api(`/api/extension/orders/${t.orderId}`, "POST", { action: "hunt", outcome, detail: detail || null }).catch(() => {});
  const url = `${amazonBase(t.market)}/gp/your-account/order-details?orderID=${encodeURIComponent(t.amazonOrderId)}`;
  const d = await readDetail(url, t.amazonOrderId);
  if (!d) { await report("error", "sayfa okunamadı"); return "error"; }
  if (d.captcha) return "captcha";
  if (d.signedOut) return "signed_out";
  if (!d.found) { await report("missing"); return "missing"; }
  if (d.cancelled) { await report("cancelled"); return "cancelled"; }
  for (const u of d.trackingUrls) {
    const tr = await readInTempTab(u, readTrackingInPage).catch(() => null);
    if (!tr || !tr.found) continue;
    await api(`/api/extension/orders/${t.orderId}`, "POST", trackingBody(tr, u));
    await report("found");
    await addLog(`Kayıp sipariş bulundu, takip yüklendi: ${t.amazonOrderId}`);
    return "found";
  }
  await report("no_tracking_yet");
  return "no_tracking_yet";
}

async function runHunt(trigger) {
  if (hunting) return { ok: false, error: "Arama zaten sürüyor" };
  if (!(await hasToken())) return { ok: false, error: "Önce eklenti anahtarını gir (Panel → Eklenti)" };
  hunting = true;
  const out = { at: new Date().toISOString(), trigger, searched: 0, found: 0, missing: 0, error: null };
  try {
    const { tasks } = await api("/api/extension/orders/hunt");
    for (const t of tasks || []) {
      out.searched++;
      let r;
      try {
        r = await huntOne(t);
      } catch (err) {
        r = "error";
        await api(`/api/extension/orders/${t.orderId}`, "POST", {
          action: "hunt", outcome: "error", detail: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        }).catch(() => {});
      }
      if (r === "captcha") {
        out.error = "Amazon doğrulama (CAPTCHA) istedi — Amazon'u açıp kendin geç, sonra tekrar dene";
        break;
      }
      if (r === "signed_out") { out.error = "Amazon hesabında oturum kapalı"; break; }
      if (r === "found") out.found++;
      if (r === "missing" || r === "cancelled") out.missing++;
      await new Promise((res) => setTimeout(res, HUNT_GAP_MS));
    }
  } catch (err) {
    out.error = (err instanceof Error ? err.message : String(err)).slice(0, 200);
  } finally {
    hunting = false;
  }
  await chrome.storage.local.set({ [HUNT_KEY]: out });
  if (out.missing > 0) {
    toast("la-hunt-miss", "Kayıp sipariş var!", `${out.missing} sipariş Amazon'da bulunamadı / iptal — panele ve Telegram'a bak.`);
  } else if (trigger === "manual") {
    toast("la-hunt-done", "Kayıp sipariş araması bitti",
      out.error ? out.error : `${out.searched} sipariş arandı · ${out.found} takip bulundu`);
  }
  return { ok: !out.error, ...out };
}

// ── Zamanlayıcı: yeni sipariş kontrolü + periyodik takip ──────────────────────
async function hasToken() {
  return Boolean((await getSettings()).token);
}

function isStartable(o) {
  return !o.autoOrderStatus && o.product?.asin && o.shipTo?.name && o.shipTo?.line1 && o.shipTo?.zip;
}

/** Bekleyen ilk siparişi arka plan sekmesinde hazırlar (oto başlat açıksa). */
async function maybeAutoStart(list) {
  if (await getLiveTask()) return false;
  const res = list ? { data: list } : await api("/api/extension/orders");
  if (res.botAutoOrder) return false; // 🔒 Lean gönderecek
  const orders = res.data || [];
  // Yalnız hiç denenmemiş siparişler: "failed" olanı tekrar tekrar denemek döngü olur.
  const next = orders.find(isStartable);
  if (!next) return false;
  await startOrder(next, { background: true });
  toast(`la-auto-${next.id}`, "Oto sipariş başladı",
    `${(next.product?.title || next.product?.asin || "Ürün").slice(0, 70)} — Amazon sekmesinde hazırlanıyor.`);
  return true;
}

async function checkNewOrders() {
  if (!(await hasToken())) return;
  const res = await api("/api/extension/orders");
  if (res.botAutoOrder) return; // 🔒 Lean gönderecek — satıcıya "sipariş ver" bildirimi yok
  const orders = res.data || [];
  const d = await chrome.storage.local.get(SEEN_KEY);
  const seen = new Set(Array.isArray(d[SEEN_KEY]) ? d[SEEN_KEY] : []);
  const fresh = orders.filter((o) => !o.autoOrderStatus && !seen.has(o.id));
  for (const o of fresh) seen.add(o.id);
  await chrome.storage.local.set({ [SEEN_KEY]: [...seen].slice(-SEEN_CAP) });

  const settings = await getSettings();
  if (settings.autoStart) {
    await maybeAutoStart(orders); // kilit yukarıda kontrol edildi
    return;
  }
  for (const o of fresh.slice(0, 3)) {
    toast(`la-new-${o.id}`, `Yeni eBay satışı — $${(o.soldPrice ?? 0).toFixed(2)}`,
      `${(o.product?.title || o.product?.asin || "Ürün").slice(0, 70)}\nTıkla: Amazon'da siparişi hazırlayayım.`);
  }
  if (fresh.length > 3) toast("la-new-more", "Yeni siparişler", `${fresh.length} yeni sipariş var — eklentiyi aç.`);
}

// Bildirime tıklamak bir kullanıcı hareketi: siparişi o an başlatmak güvenli.
chrome.notifications.onClicked.addListener(async (id) => {
  chrome.notifications.clear(id);
  if (!id.startsWith("la-new-") || id === "la-new-more") return;
  const orderId = id.slice("la-new-".length);
  try {
    const { data } = await api("/api/extension/orders");
    const order = (data || []).find((o) => o.id === orderId);
    if (!order || !isStartable(order)) {
      toast("la-new-gone", "Sipariş başlatılamadı", "Sipariş artık beklemede değil ya da adresi eksik — panele bak.");
      return;
    }
    await startOrder(order);
  } catch (err) {
    toast("la-new-err", "Sipariş başlatılamadı", err instanceof Error ? err.message : String(err));
  }
});

function ensureAlarms() {
  // Aynı adla create var olanı değiştirir — çift alarm olmaz.
  chrome.alarms.create(ORDER_ALARM, { periodInMinutes: ORDER_PERIOD_MIN, delayInMinutes: 1 });
  chrome.alarms.create(TRACK_ALARM, { periodInMinutes: TRACK_PERIOD_MIN, delayInMinutes: 5 });
  chrome.alarms.create(HUNT_ALARM, { periodInMinutes: HUNT_PERIOD_MIN, delayInMinutes: 45 });
}
chrome.runtime.onInstalled.addListener(ensureAlarms);
chrome.runtime.onStartup.addListener(ensureAlarms);

chrome.alarms.onAlarm.addListener((alarm) => {
  const run =
    alarm.name === ORDER_ALARM ? checkNewOrders :
    alarm.name === TRACK_ALARM ? async () => { if (await hasToken()) await runScan("alarm"); } :
    alarm.name === HUNT_ALARM ? async () => { if (await hasToken()) await runHunt("alarm"); } :
    null;
  if (!run) return;
  run().catch((err) => addLog(`Otomatik kontrol hatası: ${err instanceof Error ? err.message : String(err)}`));
});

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
        return await runScan("manual");
      case "LA_SCAN_STATE": {
        const alarm = await chrome.alarms.get(TRACK_ALARM);
        const d = await chrome.storage.local.get(SCAN_KEY);
        return { ok: true, running: scanning, step: scanStep, nextAt: alarm?.scheduledTime ?? null, last: d[SCAN_KEY] ?? null };
      }
      case "LA_HUNT_NOW":
        return await runHunt("manual");
      case "LA_HUNT_STATE": {
        const alarm = await chrome.alarms.get(HUNT_ALARM);
        const d = await chrome.storage.local.get(HUNT_KEY);
        return { ok: true, running: hunting, nextAt: alarm?.scheduledTime ?? null, last: d[HUNT_KEY] ?? null };
      }
      case "LA_CHECK_NOW":
        await checkNewOrders();
        return { ok: true };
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
