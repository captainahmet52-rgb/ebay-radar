// @ts-nocheck
const API_BASE = 'https://leanautomation.pro';
const ALARM_NAME = 'etsy-upload-poll';
const LISTINGS_ALARM = 'etsy-read-listings';
const LISTINGS_URL = 'https://www.etsy.com/your/shops/me/tools/listings';
// ── Çift Katman Kilit Sistemi ─────────────────────────────────
let RUN_LOCK = false;
let RUN_LOCK_TIMER = null;
function acquireRunLock(ttlMs = 20 * 60 * 1000) {
    if (RUN_LOCK)
        return false;
    RUN_LOCK = true;
    if (RUN_LOCK_TIMER)
        clearTimeout(RUN_LOCK_TIMER);
    RUN_LOCK_TIMER = setTimeout(() => {
        RUN_LOCK = false;
        RUN_LOCK_TIMER = null;
        console.warn("[EtsyFlow] RUN_LOCK auto-released by TTL.");
    }, ttlMs);
    return true;
}
function releaseRunLock() {
    RUN_LOCK = false;
    if (RUN_LOCK_TIMER)
        clearTimeout(RUN_LOCK_TIMER);
    RUN_LOCK_TIMER = null;
    console.log("[EtsyFlow] RUN_LOCK released.");
}
let STORAGE_LOCK_TIMER = null;
const STORAGE_LOCK_TIMEOUT_MS = 10 * 60 * 1000;
async function acquireStorageLock() {
    const state = await getState();
    if (state.etsyFlowRunningLock && Date.now() - (state.etsyFlowLockAt || 0) < STORAGE_LOCK_TIMEOUT_MS) {
        console.log("[EtsyFlow] Storage lock already active, cannot start new run.");
        return false;
    }
    await setState({ etsyFlowRunningLock: true, etsyFlowLockAt: Date.now() });
    if (STORAGE_LOCK_TIMER)
        clearTimeout(STORAGE_LOCK_TIMER);
    STORAGE_LOCK_TIMER = setTimeout(async () => {
        await setState({ etsyFlowRunningLock: false, etsyFlowLockAt: null });
        STORAGE_LOCK_TIMER = null;
        console.warn("[EtsyFlow] Storage lock auto-released by timeout (10 min).");
    }, STORAGE_LOCK_TIMEOUT_MS);
    console.log("[EtsyFlow] Storage lock acquired.");
    return true;
}
async function releaseStorageLock() {
    if (STORAGE_LOCK_TIMER) {
        clearTimeout(STORAGE_LOCK_TIMER);
        STORAGE_LOCK_TIMER = null;
    }
    await setState({ etsyFlowRunningLock: false, etsyFlowLockAt: null });
    console.log("[EtsyFlow] Storage lock released.");
}
// ── Bildirim ──────────────────────────────────────────────────
function notifyUploadStarting(reason = "manual") {
    const message = reason === "manual"
        ? "✋ Eller havaya! Manuel başlattın.\n⏳ 2 dakika boyunca hiçbir şeye dokunma!"
        : "🤖 Eller havaya! Otomatik yükleme başladı.\n⏳ 2 dakika boyunca hiçbir şeye dokunma!";
    const iconUrl = chrome.runtime.getURL("icon.png");
    chrome.notifications.create({ type: "basic", iconUrl, title: "EtsyFlow", message, priority: 2 }, (id) => {
        if (chrome.runtime.lastError)
            console.error("[EtsyFlow] Notification error:", chrome.runtime.lastError.message);
    });
}
// ── Storage Yardımcıları ──────────────────────────────────────
async function getState() {
    return new Promise((resolve) => {
        chrome.storage.local.get(["etsyFlowClientId", "etsyFlowLeanKey", "etsyFlowEnabled", "etsyFlowRunningLock", "etsyFlowLockAt", "etsyFlowActive", "etsyFlowListingData"], (res) => resolve(res));
    });
}
async function setState(patch) {
    return new Promise((resolve) => chrome.storage.local.set(patch, resolve));
}
// ── Etsy Sekmesi ──────────────────────────────────────────────
async function waitForEtsyTab(tabId, startLoad) {
    return new Promise((resolve, reject) => {
        let timer;
        let settled = false;
        const finish = (error, tab) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            chrome.tabs.onUpdated.removeListener(onUpdated);
            if (error)
                reject(error);
            else
                resolve(tab);
        };
        const checkReady = async () => {
            try {
                const tab = await chrome.tabs.get(tabId);
                if (tab.status === "complete" && !tab.discarded)
                    finish(null, tab);
            }
            catch (error) {
                finish(error);
            }
        };
        const onUpdated = (updatedTabId, changeInfo) => {
            if (updatedTabId === tabId && changeInfo.status === "complete")
                void checkReady();
        };
        chrome.tabs.onUpdated.addListener(onUpdated);
        timer = setTimeout(() => finish(new Error("Etsy sekmesi yüklenemedi (30 saniye).")), 30000);
        Promise.resolve().then(() => startLoad?.()).then(checkReady).catch(finish);
    });
}
async function ensureEtsyTab() {
    const tabs = await chrome.tabs.query({ url: "https://www.etsy.com/*" });
    if (tabs && tabs.length) {
        const preferred = tabs.find((t) => (t.url || "").includes("/your/shops/me/tools/listings")) ||
            tabs[0];
        if (preferred.discarded) {
            console.log("[EtsyFlow] Discarded Etsy tab found, reloading:", preferred.id);
            return waitForEtsyTab(preferred.id, () => chrome.tabs.reload(preferred.id));
        }
        return preferred.status === "complete" ? preferred : waitForEtsyTab(preferred.id);
    }
    const tab = await chrome.tabs.create({
        url: "https://www.etsy.com/your/shops/me/tools/listings",
        active: true
    });
    return waitForEtsyTab(tab.id);
}
// ── Content Script Inject + Mesaj ────────────────────────────
async function injectContentScriptAndSendMessage(tabId, message) {
    try {
        await chrome.tabs.sendMessage(tabId, message);
        console.log("[EtsyFlow] Message sent successfully (first attempt).");
        return true;
    }
    catch (e) {
        console.warn("[EtsyFlow] sendMessage failed (first attempt):", e.message);
    }
    try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ["content-script.js"] });
        console.log("[EtsyFlow] Content-script injected.");
        await new Promise((r) => setTimeout(r, 500));
        try {
            await chrome.tabs.sendMessage(tabId, message);
            console.log("[EtsyFlow] Message sent after injection.");
            return true;
        }
        catch (retryError) {
            console.error("[EtsyFlow] sendMessage failed after injection:", retryError.message);
            return false;
        }
    }
    catch (injectError) {
        console.error("[EtsyFlow] Failed to inject content-script:", injectError.message);
        return false;
    }
}
// ── Lean API yardımcıları ────────────────────────────────────
function normalizeUrl(url) { return (url || '').replace(/\/+$/, ''); }
async function fetchWithTimeout(url, options = {}, timeoutMs = 20000, retries = 3) {
    let lastErr;
    for (let i = 0; i < retries; i++) {
        if (i > 0)
            await new Promise(r => setTimeout(r, 600 * i));
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, { ...options, signal: controller.signal, mode: 'cors' });
            clearTimeout(t);
            return res;
        }
        catch (e) {
            clearTimeout(t);
            lastErr = e;
            console.warn(`[EtsyFlow] fetch attempt ${i + 1} failed: ${e.message}`);
        }
    }
    throw lastErr;
}
async function fetchProductFromLean(clientId) {
    if (!clientId)
        throw new Error('Mağaza kimliği gerekli.');
    const { etsyFlowLeanKey } = await getState();
    if (!etsyFlowLeanKey)
        throw new Error('Lean anahtarı gerekli.');
    const res = await fetchWithTimeout(`${API_BASE}/api/etsy/extension/products?clientId=${encodeURIComponent(clientId)}`, { method: 'POST', headers: { Authorization: `Bearer ${etsyFlowLeanKey}` } });
    if (!res.ok)
        throw new Error(`Ürün alma hatası: ${res.status}`);
    return (await res.json()).product || null;
}
async function pingLean() {
    const { etsyFlowClientId, etsyFlowLeanKey } = await getState();
    if (!etsyFlowClientId || !etsyFlowLeanKey)
        return;
    const response = await fetchWithTimeout(`${API_BASE}/api/etsy/extension/ping`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${etsyFlowLeanKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: etsyFlowClientId, version: chrome.runtime.getManifest().version })
    });
    if (!response.ok)
        throw new Error(`Lean bağlantısı HTTP ${response.status}`);
}
async function markProductStatus(productId, status, listingId) {
    const { etsyFlowClientId, etsyFlowLeanKey } = await getState();
    const res = await fetchWithTimeout(`${API_BASE}/api/etsy/extension/products/${encodeURIComponent(productId)}`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${etsyFlowLeanKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ clientId: etsyFlowClientId, status, listingId })
    });
    if (!res.ok)
        throw new Error(`Ürün durumu kaydedilemedi: ${res.status}`);
}
/** İlan listesinde görülen numaralar; Lean bunları yüklenen ürünlerle başlıktan eşler. */
async function sendListings(listings) {
    const { etsyFlowClientId, etsyFlowLeanKey } = await getState();
    if (!etsyFlowClientId || !etsyFlowLeanKey)
        throw new Error('Mağaza kimliği ve Lean anahtarı gerekli.');
    const res = await fetchWithTimeout(`${API_BASE}/api/etsy/extension/listings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${etsyFlowLeanKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: etsyFlowClientId, listings })
    });
    if (!res.ok)
        throw new Error(`İlan numaraları kaydedilemedi: ${res.status}`);
}
/** Yükleme bittikten sonra aynı sekmede ilan listesini açar; numarayı content-script okur. */
async function openListingsPage() {
    const { etsyFlowActive } = await getState();
    const { etsyFlowDoneTabId } = await chrome.storage.local.get('etsyFlowDoneTabId');
    await chrome.storage.local.remove('etsyFlowDoneTabId');
    if (etsyFlowActive || !etsyFlowDoneTabId)
        return;
    const tab = await chrome.tabs.get(etsyFlowDoneTabId).catch(() => null);
    if (tab?.url?.startsWith('https://www.etsy.com/your/shops/me/'))
        await chrome.tabs.update(tab.id, { url: LISTINGS_URL });
}
async function toListingData(product) {
    const images = product.images || [];
    if (![5, 10].includes(images.length))
        throw new Error('Ürün görsel sayısı 5 veya 10 olmalı.');
    const tags = Array.isArray(product.tags)
        ? product.tags.join(', ')
        : (product.tags || '');
    const currency = product.stores?.currency || 'USD';
    // Önce admin tablosundan güncel fiyatı al, bulamazsa ürünün kendi fiyatına bak
    const price = Number(product.price);
    if (!Number.isFinite(price) || price <= 0)
        throw new Error('Ürün fiyatı geçersiz.');
    return {
        id: product.id,
        title: product.title || '',
        description: product.description || '',
        price,
        tags,
        category: product.category || '',
        sub_category: product.sub_category || '',
        image_urls: images,
        image_1_url: images[0] || null,
        image_2_url: images[1] || null,
        image_3_url: images[2] || null,
    };
}
// ── Ana İş Akışı ─────────────────────────────────────────────
async function runOnce(reason = "manual") {
    const stateCheck = await getState();
    if (stateCheck.etsyFlowActive) {
        await setState({ etsyFlowLastResult: "Önceki ürünün Etsy işlemi sürüyor." });
        return;
    }
    if (stateCheck.etsyFlowRunningLock && Date.now() - (stateCheck.etsyFlowLockAt || 0) < STORAGE_LOCK_TIMEOUT_MS) {
        console.log("[EtsyFlow] runOnce skipped: storage lock active.");
        await setState({ etsyFlowLastResult: "Zaten yükleme var, bekleniyor." });
        return;
    }
    if (!acquireRunLock()) {
        console.log("[EtsyFlow] runOnce skipped: already running.");
        await setState({ etsyFlowLastResult: "Zaten yükleme çalışıyor, yeni tetik yok sayıldı." });
        return;
    }
    if (!(await acquireStorageLock())) {
        releaseRunLock();
        await setState({ etsyFlowLastResult: "Zaten yükleme var, bekleniyor." });
        return;
    }
    let claimedProductId = null;
    try {
        const { etsyFlowEnabled } = await getState();
        if (!etsyFlowEnabled && reason !== "manual") {
            await releaseStorageLock();
            releaseRunLock();
            return;
        }
        await setState({ etsyFlowLastRun: Date.now(), etsyFlowLastError: "" });
        await pingLean();
        const { etsyFlowClientId } = await getState();
        // Lean sunucusundan ürün çek
        let product;
        try {
            product = await fetchProductFromLean(etsyFlowClientId);
        }
        catch (e) {
            await setState({ etsyFlowLastError: String(e.message || e) });
            await releaseStorageLock();
            releaseRunLock();
            return;
        }
        if (!product) {
            await setState({
                etsyFlowLastResult: "Bekleyen ürün yok.",
                etsyFlowLastRun: Date.now()
            });
            await releaseStorageLock();
            releaseRunLock();
            return;
        }
        claimedProductId = product.id;
        // Processing olarak işaretle
        const data = await toListingData(product);
        notifyUploadStarting(reason);
        await setState({
            etsyFlowListingData: data,
            etsyFlowActive: true,
            etsyFlowLastResult: `Ürün alındı: ${data.title}`,
            etsyFlowLastRun: Date.now()
        });
        const tab = await ensureEtsyTab();
        const messageSent = await injectContentScriptAndSendMessage(tab.id, { type: "START_FULL_FLOW", data });
        if (!messageSent) {
            await markProductStatus(product.id, 'waiting'); // rollback
            await setState({
                etsyFlowLastError: "Content-script'e mesaj gönderilemedi.",
                etsyFlowActive: false,
                etsyFlowListingData: null
            });
            await releaseStorageLock();
            releaseRunLock();
            return;
        }
    }
    catch (error) {
        if (claimedProductId)
            await markProductStatus(claimedProductId, 'waiting').catch(() => { });
        await setState({ etsyFlowLastError: String(error?.message || error), etsyFlowActive: false, etsyFlowListingData: null });
    }
    finally {
        const st = await getState();
        if (!st.etsyFlowActive) {
            await releaseStorageLock();
            releaseRunLock();
        }
    }
}
// ── Auto Mode ─────────────────────────────────────────────────
async function enableAuto() {
    await setState({ etsyFlowEnabled: true });
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
    await recoverStaleFlow();
    await runOnce("auto-enable");
}
async function disableAuto() {
    await setState({ etsyFlowEnabled: false });
    // Alarm, elle başlatılmış işlerin zaman aşımı kurtarması için de gereklidir.
}
async function recoverStaleFlow() {
    const state = await getState();
    if (!state.etsyFlowActive || !state.etsyFlowListingData?.id)
        return false;
    const lastRun = await new Promise((resolve) => chrome.storage.local.get(["etsyFlowLastRun"], (row) => resolve(row.etsyFlowLastRun || 0)));
    if (Date.now() - lastRun < 20 * 60 * 1000)
        return false;
    await markProductStatus(state.etsyFlowListingData.id, 'failed');
    await setState({
        etsyFlowActive: false,
        etsyFlowListingData: null,
        etsyFlowLastError: "Etsy işlemi zaman aşımına uğradı. Yeniden sıraya almadan önce Etsy'deki ilanı kontrol et."
    });
    await releaseStorageLock();
    releaseRunLock();
    return true;
}
chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === LISTINGS_ALARM)
        void openListingsPage().catch((error) => console.warn("[EtsyFlow] İlan listesi açılamadı:", error));
    if (alarm.name === ALARM_NAME) {
        void recoverStaleFlow().then(async () => {
            const { etsyFlowEnabled } = await getState();
            if (etsyFlowEnabled)
                await runOnce("auto");
        }).catch((error) => {
            console.error("[EtsyFlow] Stale flow recovery failed:", error);
        });
    }
});
// ── Mesaj Dinleyici ───────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    (async () => {
        try {
            if (message.type === "SAVE_CLIENT_ID") {
                await setState({ etsyFlowClientId: message.clientId });
                sendResponse({ ok: true });
                return;
            }
            if (message.type === "SAVE_LEAN_KEY") {
                if (!/^lak_[A-Za-z0-9_-]{32}$/.test(message.key || '')) {
                    sendResponse({ ok: false, error: 'Geçersiz anahtar' });
                    return;
                }
                await setState({ etsyFlowLeanKey: message.key });
                sendResponse({ ok: true });
                return;
            }
            if (message.type === "SET_ENABLED") {
                if (message.enabled)
                    await enableAuto();
                else
                    await disableAuto();
                sendResponse({ ok: true });
                return;
            }
            if (message.type === "RUN_NOW") {
                await recoverStaleFlow();
                await runOnce("manual");
                sendResponse({ ok: true });
                return;
            }
            if (message.type === "GET_STATE") {
                const st = await getState();
                chrome.storage.local.get(["etsyFlowLastRun", "etsyFlowLastResult", "etsyFlowLastError"], (extra) => sendResponse({ ok: true, ...st, ...extra }));
                return;
            }
            if (message.type === "FLOW_DONE") {
                console.log("[EtsyFlow] FLOW_DONE received:", message);
                // Ürün ID'sini storage'dan al
                const stored = await new Promise(r => chrome.storage.local.get(['etsyFlowListingData'], r));
                const productId = stored.etsyFlowListingData?.id;
                if (!productId)
                    throw new Error("İşlenen ürün kimliği bulunamadı; Etsy ilanını kontrol et.");
                if (message.ok) {
                    if (productId)
                        await markProductStatus(productId, 'uploaded', message.listingId);
                    const resultMsg = message.listingId
                        ? `Tamamlandı (Listing ID: ${message.listingId})`
                        : "Tamamlandı";
                    await setState({
                        etsyFlowActive: false,
                        etsyFlowListingData: null,
                        etsyFlowLastResult: resultMsg,
                        etsyFlowLastError: ""
                    });
                    console.log("[EtsyFlow] Ürün başarıyla yüklendi:", resultMsg);
                }
                else {
                    if (productId)
                        await markProductStatus(productId, 'failed');
                    const errorMsg = message.error || "Bilinmeyen hata";
                    await setState({
                        etsyFlowActive: false,
                        etsyFlowListingData: null,
                        etsyFlowLastError: errorMsg,
                        etsyFlowLastResult: "Hata ile tamamlandı"
                    });
                    console.error("[EtsyFlow] Yükleme hatası:", errorMsg);
                }
                releaseRunLock();
                await releaseStorageLock();
                if (message.ok && sender.tab?.id) {
                    // Buradaki hata yüklemenin sonucunu bozmasın
                    await setState({ etsyFlowDoneTabId: sender.tab.id })
                        .then(() => chrome.alarms.create(LISTINGS_ALARM, { delayInMinutes: 0.5 }))
                        .catch((error) => console.warn("[EtsyFlow] İlan listesi zamanlanamadı:", error));
                }
                sendResponse({ ok: true });
                return;
            }
            if (message.type === "LISTINGS_SEEN") {
                await sendListings(message.listings);
                sendResponse({ ok: true });
                return;
            }
            if (message.type === "START_AUTOMATION") {
                await setState({ etsyFlowClientId: message.clientId });
                await runOnce("manual");
                sendResponse({ ok: true });
                return;
            }
            sendResponse({ ok: false, error: "Unknown message type" });
        }
        catch (e) {
            if (message.type === 'FLOW_DONE') {
                releaseRunLock();
                await releaseStorageLock();
                // Ürün kimliğini koru; sonraki alarm 20 dakika sonunda manuel kontrol
                // durumuna geçirsin. Burada temizlersek sunucudaki "processing" kilitli kalır.
                await setState({ etsyFlowActive: true, etsyFlowLastError: `Sonuç Lean'e kaydedilemedi: ${String(e.message || e)}` });
            }
            sendResponse({ ok: false, error: String(e.message || e) });
        }
    })();
    return true;
});
// ── Startup ───────────────────────────────────────────────────
chrome.action.onClicked.addListener((tab) => {
    chrome.sidePanel.open({ windowId: tab.windowId });
});
chrome.runtime.onInstalled.addListener(async () => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => { });
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
});
chrome.runtime.onStartup.addListener(async () => {
    await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
    console.log("[EtsyFlow] onStartup: recovery alarm restored");
});
