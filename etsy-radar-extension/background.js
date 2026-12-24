"use strict";
const API = "https://leanautomation.pro/api/etsy/radar/collect";
const ALARM = "lean-radar-next";
const defaults = { running: false, blocked: false, searchIndex: null, pageCount: 0, zeroSearches: 0, searchesToday: 0, shopsToday: 0, listingsToday: 0, matchesToday: 0, tabId: null, waitingSince: 0, shopQueue: [], day: new Date().toISOString().slice(0, 10), lastError: "", job: null, retry: 0 };
let busy = false;
const random = (min, max) => Math.floor(min + Math.random() * (max - min + 1));
async function state() { const s = await chrome.storage.local.get(defaults); const day = new Date().toISOString().slice(0, 10); if (s.day === day) return s; const reset = { day, searchesToday: 0, shopsToday: 0, listingsToday: 0, matchesToday: 0 }; await save(reset); return { ...s, ...reset }; }
async function save(v) { await chrome.storage.local.set(v); }
async function request(path, method, body) {
  const { apiKey } = await chrome.storage.local.get("apiKey");
  if (!apiKey) throw Object.assign(new Error("Anahtar gerekli"), { status: 401 });
  const response = await fetch(path, { method, headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw Object.assign(new Error(response.status === 401 ? "Anahtar geçersiz" : `Sunucu hatası (${response.status})`), { status: response.status });
  return response.json();
}
function schedule(ms) { chrome.alarms.clear(ALARM); chrome.alarms.create(ALARM, { when: Date.now() + Math.max(30000, ms) }); }
async function ownedTab() {
  const s = await state();
  try { if (s.tabId != null) { const tab = await chrome.tabs.get(s.tabId); if (/^https:\/\/(www\.etsy\.com|([a-z0-9-]+\.)*aliexpress\.(com|us))\//.test(tab.url || "")) return tab; } } catch (_) { }
  const tab = await chrome.tabs.create({ url: "https://www.etsy.com/", active: false });
  await save({ tabId: tab.id }); return tab;
}
async function plan() { return request(API, "GET"); }
async function nextJob() {
  const p = await plan();
  const s = await state();
  // Panelde bekleyen kullanıcı var; benzer araması sıranın önüne geçer.
  const pending = Array.isArray(p.matches) ? p.matches[0] : null;
  if (pending) {
    const job = { id: crypto.randomUUID(), type: "match", matchId: pending.id, query: pending.query };
    await save({ job }); return job;
  }
  const searches = Array.isArray(p.searches) ? p.searches : [];
  const shops = Array.isArray(s.shopQueue) ? s.shopQueue : [];
  const index = s.searchIndex == null ? (searches.length ? random(0, searches.length - 1) : 0) : s.searchIndex;
  if (shops.length) {
    const shopName = shops[0]; const job = { id: crypto.randomUUID(), type: "shop", shopName };
    await save({ shopQueue: shops.slice(1), job }); return job;
  }
  if (searches.length) {
    const item = searches[index % searches.length];
    const job = { id: crypto.randomUUID(), type: "search", ...item };
    await save({ searchIndex: (index + 1) % searches.length, shopQueue: (Array.isArray(p.shops) ? p.shops : []).slice(0, 8), job }); return job;
  }
  schedule(60000); return null;
}
async function begin() {
  if (busy) return; busy = true;
  try {
    const s = await state(); if (!s.running) return;
    let job = s.job;
    if (!job) job = await nextJob();
    if (!job) return;
    const tab = await ownedTab();
    await save({ job, waitingSince: Date.now() });
    await chrome.tabs.update(tab.id, { url: job.type === "match" ? `https://www.aliexpress.com/w/wholesale-${encodeURIComponent(job.query.trim().replace(/\s+/g, "-"))}.html` : job.type === "search" ? `https://www.etsy.com/search?q=${encodeURIComponent(job.query)}&ref=search_bar` : `https://www.etsy.com/shop/${encodeURIComponent(job.shopName)}` });
    schedule(90000);
  } catch (e) { await handleError(e); }
  finally { busy = false; }
}
async function handleError(error) {
  const s = await state(); if (!s.running) return;
  const status = Number(error.status) || 0;
  if (status === 401) { await save({ running: false, lastError: "Anahtar geçersiz", job: null }); chrome.alarms.clear(ALARM); return; }
  if (status === 400) { await save({ running: false, lastError: error.message || "Geçersiz veri", job: null }); chrome.alarms.clear(ALARM); return; }
  const retry = (s.retry || 0) + 1;
  if (retry <= 3) { await save({ retry, lastError: error.message || "Ağ hatası" }); schedule(60000); }
  else { await save({ retry: 0, lastError: error.message || "Ağ hatası" }); schedule(600000); }
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  (async () => {
    const s = await state();
    if (msg && msg.type === "START") { await save({ running: true, blocked: false, lastError: "", job: null }); schedule(30000); await begin(); return { ok: true }; }
    if (msg && msg.type === "STOP") { await save({ running: false, job: null }); await chrome.alarms.clear(ALARM); return { ok: true }; }
    if (msg && msg.type === "SAVE_KEY") { await save({ apiKey: msg.key }); return { ok: true }; }
    if (msg && msg.type === "PAGE_READY" && sender.tab && sender.tab.id === s.tabId && s.running && s.job) { chrome.tabs.sendMessage(sender.tab.id, { type: "READ", job: s.job }); return { ok: true }; }
    if (msg && msg.type === "PAGE_RESULT" && sender.tab && sender.tab.id === s.tabId && s.running && s.job && msg.jobId === s.job.id) {
      if (msg.result.blocked) { await save({ running: false, blocked: true, lastError: s.job.type === "match" ? "AliExpress doğrulama istiyor. Sekmede doğrulamayı sen geç, sonra Başlat'a bas." : "Etsy doğrulama istiyor. Sekmede doğrulamayı sen geç, sonra Başlat'a bas.", job: null }); await chrome.alarms.clear(ALARM); return { ok: true }; }
      try {
        const out = await request(API, "POST", msg.result);
        if (s.job.type === "search") {
          const zeroSearches = (msg.result.listings || []).length ? 0 : (s.zeroSearches || 0) + 1;
          if (zeroSearches >= 5) { await save({ running: false, lastError: "Etsy sayfa yapısı değişmiş olabilir", job: null }); await chrome.alarms.clear(ALARM); return { ok: true }; }
          await save({ searchesToday: s.searchesToday + 1, listingsToday: s.listingsToday + (msg.result.listings || []).length, zeroSearches, pageCount: s.pageCount + 1, retry: 0, job: null });
        } else if (s.job.type === "match") await save({ matchesToday: s.matchesToday + 1, pageCount: s.pageCount + 1, retry: 0, job: null });
        else await save({ shopsToday: s.shopsToday + 1, pageCount: s.pageCount + 1, retry: 0, job: null });
        if (Number(out.saved) < 0) return { ok: true };
        const count = s.pageCount + 1; schedule(count % 25 === 0 ? random(180000, 360000) : random(30000, 50000));
      } catch (e) { await handleError(e); }
      return { ok: true };
    }
    return { ok: false };
  })().then(respond).catch((e) => respond({ ok: false, error: e.message })); return true;
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM) return;
  const s = await state();
  if (s.running && s.job && s.waitingSince && Date.now() - s.waitingSince >= 90000) {
    // Sunucuda "failed" olmazsa aynı bekleyen arama hep ilk sırada kalıp her şeyi tıkar.
    if (s.job.type === "match") await request(API, "POST", { type: "match", matchId: s.job.matchId, items: [] }).catch(() => {});
    await save({ job: null, waitingSince: 0, lastError: "Sayfa yanıt vermedi; sonraki adıma geçildi." });
    schedule(30000);
    return;
  }
  begin();
});
// Rozet popup kapalıyken de görünsün: doğrulama bekleniyorsa kırmızı "!".
chrome.storage.onChanged.addListener((changes) => {
  if (!changes.blocked) return;
  chrome.action.setBadgeBackgroundColor({ color: "#b12704" });
  chrome.action.setBadgeText({ text: changes.blocked.newValue ? "!" : "" });
});
async function restore() { const s = await state(); if (s.running) schedule(30000); }
chrome.runtime.onStartup.addListener(restore);
chrome.runtime.onInstalled.addListener(restore);
