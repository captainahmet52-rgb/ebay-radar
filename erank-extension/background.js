// ============================================================
// Lean eRank Kelime — arka plan
// ============================================================
// Dakikada bir leanautomation.pro'ya "sırada ne var" diye sorar. Kelime gelirse kendi
// sekmesinde eRank Keyword Tool'u açar, sayfaya gelen rakamları okur, geri yollar.
// Hızı ve günlük hakkı SUNUCU belirler (src/lib/etsy/erank.ts); üyeliğin hakkı aşılmaz.
// Giriş ya da doğrulama istenirse çözmeye çalışmaz: durur, "Başlat"a basılmasını bekler.

const API = "https://leanautomation.pro/api/scanner/erank";
const KEY_RE = /^lean_scan_[A-Za-z0-9_-]{20,}$/;
const VERSION = chrome.runtime.getManifest().version;
const TOOL = "https://members.erank.com/keyword-tool";
let busy = false;

const get = (keys) => chrome.storage.local.get(keys);
const set = (v) => chrome.storage.local.set(v);

async function log(text) {
  const { logs = [] } = await get("logs");
  const t = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  await set({ logs: [`${t} · ${text}`, ...logs].slice(0, 60) });
}

async function api(body) {
  const { key } = await get("key");
  if (!KEY_RE.test(key || "")) throw new Error("Anahtar girilmemiş ya da geçersiz");
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ ...body, version: VERSION }),
    signal: AbortSignal.timeout(60000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `Lean HTTP ${res.status}`), { status: res.status });
  return json;
}

// ── eRank sayfasının içinde çalışır ────────────────────────
async function collect(keyword) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cap = window.__leanErank;
  const same = (n) => { const g = cap?.got[n]; return g && String(g.keyword).toLowerCase() === keyword.toLowerCase() ? g : null; };
  const quota = () => cap?.quota || cap?.findQuota?.(window.__DATA__) || null;
  if (location.pathname.startsWith("/login")) return { state: "login" };
  if (!cap) return { state: "error", note: "Sayfa okuyucu yüklenmedi" };

  for (let i = 0; i < 90; i++) {
    if (location.pathname.startsWith("/login")) return { state: "login" };
    if (/just a moment|attention required/i.test(document.title) || document.querySelector('iframe[src*="challenges.cloudflare.com"]')) return { state: "blocked", note: "Doğrulama sayfası" };
    const bad = Object.values(cap.status).find((s) => s === 401 || s === 403 || s === 419 || s === 429);
    if (bad) {
      const q = quota();
      if (q?.exceeded || (q && q.used >= q.limit)) return { state: "quota", quota: q };
      return { state: bad === 401 || bad === 419 ? "login" : "blocked", note: `eRank HTTP ${bad}`, quota: q };
    }
    if (same("stats") && same("related-searches")) break;
    await sleep(500);
  }
  // Oturumsuz ziyaretçiye de sayfa açılıyor (deneme hakkıyla): hesap yoksa arama sayılmaz.
  if (!window.__DATA__?.user) return { state: "login", note: "eRank hesabı görünmüyor" };
  const q = quota();
  const rel = same("related-searches");
  if (!rel && !same("stats")) {
    return q?.exceeded || (q && q.used >= q.limit) ? { state: "quota", quota: q } : { state: "error", note: "eRank 45 saniyede cevap vermedi", quota: q };
  }

  const payload = { stats: same("stats")?.data, near: same("near-matches")?.data, related: rel?.data };
  if (rel) {
    // Tablodaki "100 satır göster" seçeneğinin isteği; ardından sayfanın yaptığı gibi rekabet ve zorluk.
    const call = async (url, body) => {
      const r = await fetch(url, { method: body ? "POST" : "GET", headers: rel.headers, credentials: "include", body: body ? JSON.stringify(body) : undefined });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    };
    try {
      const url = new URL(rel.url);
      const base = { keyword, marketplace: url.searchParams.get("marketplace"), country: url.searchParams.get("country") };
      url.searchParams.set("page", "1");
      url.searchParams.set("per_page", "100");
      payload.related = await call(url.href);
      const rows = (Array.isArray(payload.related) ? payload.related : payload.related?.data || []).filter((r) => r?.keyword);
      const words = rows.map((r) => r.keyword);
      if (words.length) {
        await sleep(1000);
        payload.competition = await call("/api/keyword-tool/competition", { ...base, keywords: words });
        payload.difficulty = {};
        for (let i = 0; i < rows.length; i += 50) {
          const competition = {}, avg_searches = {};
          for (const r of rows.slice(i, i + 50)) {
            const k = r.keyword.toLowerCase();
            competition[k] = (payload.competition[k] ?? r.competition)?.order_value ?? 0;
            avg_searches[k] = r.avg_searches?.order_value ?? 0;
          }
          Object.assign(payload.difficulty, await call("/api/keyword-tool/keyword-difficulty", { ...base, competition, avg_searches, row_offset: i }));
        }
      }
    } catch (e) {
      const m = String(e?.message || e);
      // Eldeki kadarı yine gider; engelse sunucu bekletsin.
      if (/HTTP (401|419)/.test(m)) return { state: "login", note: `100 satır: ${m}`, quota: q };
      if (/HTTP (403|429)/.test(m)) return { state: "blocked", note: `100 satır: ${m}`, quota: q };
      return { state: "ok", payload, quota: q, note: `kısmi: ${m}` };
    }
  }
  return { state: "ok", payload, quota: q };
}

async function toolTab(url) {
  const { tabId } = await chrome.storage.session.get("tabId");
  const old = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
  const tab = old ? await chrome.tabs.update(tabId, { url }) : await chrome.tabs.create({ url, active: false });
  await chrome.storage.session.set({ tabId: tab.id });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const t = await chrome.tabs.get(tab.id);
    if (t.status === "complete" && i > 1) return tab.id;
  }
  throw new Error("eRank sayfası 30 saniyede açılmadı");
}

async function search(keyword) {
  try {
    const tabId = await toolTab(`${TOOL}?${new URLSearchParams({ keyword, country: "USA", source: "etsy" })}`);
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: collect, args: [keyword] });
    return r?.result || { state: "error", note: "Sayfa cevap vermedi" };
  } catch (e) {
    return { state: "error", note: String(e?.message || e).slice(0, 200) };
  }
}

async function tick(resume = false) {
  if (busy) return;
  const { running, nextAt = 0 } = await get(["running", "nextAt"]);
  if (!running || (!resume && Date.now() < nextAt)) return;
  busy = true;
  try {
    const step = await api({ a: "next", resume });
    await set({ name: step.name });
    if (step.action !== "search") {
      // En çok 5 dakikada bir yeniden sorulur: panel eklentinin yaşadığını görsün.
      await set({ status: step.reason, nextAt: Date.now() + Math.min(300, Math.max(30, step.seconds)) * 1000 });
      return;
    }
    await set({ status: `Aranıyor: ${step.keyword}` });
    const r = await search(step.keyword);
    const saved = await api({ a: "result", keyword: step.keyword, ...r });
    await log(saved.state === "ok" ? `${step.keyword} → ${saved.rows} kelime, ${saved.good} iyi` : `${step.keyword} → ${saved.state}${r.note ? ` (${r.note})` : ""}`);
    // Giriş / doğrulama: kendiliğinden tekrar denenmez, insan halledip "Başlat"a basar
    if (r.state === "login" || r.state === "blocked") {
      await set({ running: false, status: r.state === "login" ? "eRank girişi gerekli: giriş yapıp Başlat'a bas" : "eRank engeli/doğrulaması: elle geçip Başlat'a bas" });
    } else {
      await set({ status: "Sıradaki arama bekleniyor", nextAt: Date.now() + 30000 });
    }
  } catch (e) {
    const m = String(e?.message || e).slice(0, 200);
    await log(`Hata: ${m}`);
    const rejected = e?.status === 401 || e?.status === 403;
    await set({ status: `Hata: ${m}`, nextAt: Date.now() + 120000, ...(rejected ? { running: false } : {}) });
  } finally {
    busy = false;
  }
}

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create("tick", { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("tick", { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "tick") tick(); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  (async () => {
    if (m.type === "start") {
      await set({ running: true, nextAt: 0, status: "Başlıyor…" });
      await chrome.alarms.create("tick", { periodInMinutes: 1 });
      tick(true);
    }
    if (m.type === "stop") {
      await set({ running: false, status: "Durduruldu" });
      await api({ a: "stop" }).catch(() => {});
    }
    reply({ ok: true });
  })();
  return true;
});
