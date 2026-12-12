const $ = (id) => document.getElementById(id);
const KEYS = ["mode", "serverKeyMode", "primeOnly", "lastLog", "ideas", "round", "page", "phase", "running", "resumeAt", "results", "outbox", "stats", "serverUrl", "apiKey",
  "verifyHold", "pauseMsg", "userSet", "paceSettings", "agentMarket", ...SETTING_KEYS];
const store = chrome.storage.local;

function parseIdeas() {
  return $("ideas").value.split("\n").map(s => s.trim()).filter(Boolean);
}

// Yerelde duran tüm satırlar: yerel mod sonuçları + gönderilemeyenler
function localRows(s) {
  const rows = [];
  for (const [keyword, items] of Object.entries(s.results || {})) for (const it of items) rows.push({ keyword, ...it });
  for (const o of s.outbox || []) for (const it of o.payload.asins) rows.push({ keyword: o.payload.keyword, ...it });
  return rows;
}

const clock = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

// Kullanıcının popup'ta KENDİ değiştirdiği ayarlar (userSet) sunucu temposunun üstündedir.
// Boş bırakılan alan sunucu temposuna / varsayılana geri döner.
async function trackUserSet(key, inputEl) {
  const { userSet = [] } = await store.get("userSet");
  const set = new Set(userSet);
  if (inputEl.value === "") set.delete(key); else set.add(key);
  await store.set({ userSet: [...set] });
}
// Elle değiştirilmemiş alanlar etkin değeri (sunucu temposu ya da varsayılan) gösterir
function syncSettingInputs(s, keys, defaults) {
  for (const k of keys) {
    const el = $(k);
    if (document.activeElement === el || (s.userSet || []).includes(k)) continue;
    const v = String(effectiveSetting(s, k, defaults));
    if (el.value !== v) el.value = v;
  }
}

function render(s) {
  syncSettingInputs(s, SETTING_KEYS, DEFAULTS);
  if ((s.mode || "collector") !== "collector") return;
  const serverMode = !!(s.serverUrl || "").trim();
  $("mode").textContent = serverMode ? "Mod: kelimeler sunucudan alınıyor" : "Mod: yerel liste";

  const round = s.round || [];
  const cur = round[0];
  const left = s.resumeAt ? s.resumeAt - Date.now() : 0;
  let text;
  if (!s.running) {
    text = round.length ? `Durduruldu. Başlat'a basınca "${cur.keyword}" ile devam eder.` : "Hazır. Amazon sekmesini açıp Başlat'a bas.";
  } else if (s.verifyHold) {
    text = HOLD_MESSAGE;
  } else if (s.pauseMsg) {
    text = s.pauseMsg;
  } else {
    text = {
      fetch: "Yeni tur hazırlanıyor…",
      search: cur ? `"${cur.keyword}" aranıyor` : "Aranıyor",
      collect: cur ? `"${cur.keyword}" — sayfa ${s.page || 1} / ${s.maxPages || DEFAULTS.maxPages}` : "Taranıyor",
      between: `Sıradaki kelimeye ${clock(left)}`,
      rest: `Tur bitti, mola: ${clock(left)}`,
      empty: `Sunucuda kelime yok, tekrar sorulmasına ${clock(left)}`
    }[s.phase] || "Çalışıyor";
  }
  $("status").textContent = text;
  $("round").textContent = round.length ? `Bu turda kalan: ${round.map(r => r.keyword).join(", ")}` : "";
  $("log").textContent = s.lastLog ? "Son adım: " + s.lastLog : "";

  const st = s.stats || {};
  const pending = (s.outbox || []).length;
  $("stats").textContent = `Sunucuya gönderilen: ${st.sentKeywords || 0} kelime, ${st.sentAsins || 0} ASIN · Gönderilmeyi bekleyen: ${pending} kelime`;
  $("flush").style.display = pending ? "" : "none";

  const rows = localRows(s);
  const unique = [...new Set(rows.map(r => r.asin))];
  $("localCount").textContent = unique.length;
  $("asins").value = unique.join("\n");

  if (document.activeElement !== $("ideas")) {
    const list = (s.ideas || []).join("\n");
    if ($("ideas").value !== list) $("ideas").value = list;
  }
}

async function refresh() { render(await store.get(KEYS)); }

async function load() {
  const s = await store.get(KEYS);
  if (!s.ideas) { s.ideas = DEFAULT_IDEAS_FALLBACK; await store.set({ ideas: s.ideas }); }
  // Sunucu adresi ilk açılışta varsayılan Lean adresi; kullanıcı boşaltırsa yerel liste kullanılır
  if (s.serverUrl == null) { s.serverUrl = DEFAULT_SERVER; await store.set({ serverUrl: s.serverUrl }); }
  $("serverUrl").value = s.serverUrl || "";
  $("apiKey").value = s.apiKey || "";
  for (const k of SETTING_KEYS) $(k).value = effectiveSetting(s, k, DEFAULTS);
  $("primeOnly").checked = s.primeOnly !== false;
  $("ideas").value = (s.ideas || []).join("\n");
  render(s);
}
const DEFAULT_IDEAS_FALLBACK = [];

function settings() {
  const out = {};
  for (const k of SETTING_KEYS) {
    const v = Number($(k).value);
    out[k] = $(k).value !== "" && isFinite(v) ? Math.max(0, v) : DEFAULTS[k];
  }
  out.maxPages = Math.max(1, Math.round(out.maxPages));
  out.roundMin = Math.max(1, Math.round(out.roundMin));
  out.roundMax = Math.max(1, Math.round(out.roundMax));
  for (const [a, b] of [["roundMin", "roundMax"], ["goMin", "goMax"], ["scrollMin", "scrollMax"], ["nextMin", "nextMax"],
    ["betweenMin", "betweenMax"], ["restMin", "restMax"], ["emptyMin", "emptyMax"]]) {
    if (out[a] > out[b]) [out[a], out[b]] = [out[b], out[a]];
  }
  return out;
}

// Ayarlar ve yerel liste değiştikçe kaydet
for (const k of SETTING_KEYS) $(k).addEventListener("change", async () => { await trackUserSet(k, $(k)); store.set(settings()); });
$("primeOnly").addEventListener("change", () => store.set({ primeOnly: $("primeOnly").checked }));
$("ideas").addEventListener("input", () => store.set({ ideas: parseIdeas() }));

function serverMsg(text, cls) { $("serverMsg").textContent = text; $("serverMsg").className = "hint " + (cls || ""); }

$("saveServer").addEventListener("click", async () => {
  const url = $("serverUrl").value.trim().replace(/\/+$/, "");
  const key = $("apiKey").value.trim();
  if (!url) {
    await store.set({ serverUrl: "", apiKey: key });
    serverMsg("Sunucu adresi kaldırıldı, yerel liste kullanılacak.");
    return;
  }
  let origin;
  try { origin = new URL(url).origin; } catch { serverMsg("Adres geçersiz. https:// ile başlayan tam adres gir.", "err"); return; }
  if (!ALLOWED_SERVER_ORIGINS.includes(origin)) {
    serverMsg(`Bu adres izinli değil. Yalnız ${ALLOWED_SERVER_ORIGINS.join(" ve ")} kullanılabilir.`, "err");
    return;
  }
  if (!key) { serverMsg("API anahtarı gir (Kaptan Paneli › Eklentiler › Anahtar oluştur).", "err"); return; }
  if (!/^lean_scan_/.test(key)) { serverMsg('Anahtar "lean_scan_" ile başlamalı. Kaptan Paneli › Eklentiler\'den kopyala.', "err"); return; }

  await store.set({ serverUrl: url, apiKey: key });
  // Manifest'te zaten tanımlı sunucular; kullanıcı izni geri çektiyse yeniden iste
  const granted = (await chrome.permissions.contains({ origins: [origin + "/*"] }).catch(() => false)) ||
    (await chrome.permissions.request({ origins: [origin + "/*"] }).catch(() => false));
  if (!granted) { serverMsg("Eklentinin bu siteye erişim izni verilmedi. Tekrar dene ve izin ver.", "err"); return; }

  serverMsg("Bağlantı test ediliyor…");
  const r = await chrome.runtime.sendMessage({ type: "PING_SERVER" });
  if (r && r.ok) {
    showSvcName(r.data && r.data.name);
    const named = r.data && r.data.name ? ` Bu eklenti: "${r.data.name}".` : "";
    const keyMode = r.data && r.data.mode;
    if (keyMode && MODE_NAMES[keyMode]) {
      const { mode } = await store.get("mode");
      const name = MODE_NAMES[keyMode];
      if ((mode || "collector") !== keyMode) {
        await window.setMode(keyMode);
        serverMsg(`Bağlantı başarılı.${named} Bu anahtar "${name}" modunda olduğu için mod otomatik değiştirildi.`, "ok");
      } else serverMsg(`Bağlantı başarılı.${named} Anahtar modu: ${name}.`, "ok");
    } else serverMsg("Bağlantı başarılı." + named, "ok");
    // Test yalnız bağlantıyı dener, çalıştırmaz; mod değişimi de çalışmayı durdurur.
    // Kurulumda en sık takılma buydu (VDS4, 4 Ara 2026): eklenti "bağlı" görünüp hiç iş istemiyordu.
    // Amazon sekmesindeysek kendisi başlar, değilsek açıkça söyler.
    const { running } = await store.get("running");
    if (!running) {
      if (await getAmazonTab()) {
        $("start").click();
        $("serverMsg").textContent += " Çalışma başlatıldı.";
      } else {
        $("serverMsg").textContent += " ŞİMDİ: Amazon sekmesini aç, eklentiye tıkla ve Başlat'a bas — yoksa iş istemez.";
      }
    }
  }
  else serverMsg("Bağlantı başarısız: " + (r ? r.error : "yanıt yok"), "err");
});

async function getAmazonTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab && /amazon\./.test(tab.url || "") ? tab : null;
}

async function ensureContentScript(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: "PING" });
    if (r && r.ok) return;
  } catch (e) { /* yoksa ekle */ }
  await chrome.scripting.executeScript({ target: { tabId }, files: ["lean-shared.js", "product-map.js", "content.js", "product.js"] });
  await new Promise(r => setTimeout(r, 300));
}

$("start").addEventListener("click", async () => {
  if (((await store.get("mode")).mode || "collector") !== "collector") return; // popup-product.js
  const s = await store.get(["serverUrl", "round", "phase"]);
  const serverMode = !!(s.serverUrl || "").trim();
  const ideas = parseIdeas();
  if (!serverMode && !ideas.length && !(s.round || []).length) {
    $("status").textContent = "Sunucu adresi gir ya da yerel listeye en az bir kelime ekle.";
    return;
  }
  const tab = await getAmazonTab();
  if (!tab) { $("status").textContent = "Önce bir Amazon sayfası aç, sonra Başlat'a bas."; return; }

  await store.set({ ideas, running: true, phase: s.phase || "fetch", wdLastBeat: Date.now(), wdReloads: 0, pauseMsg: null, ...settings() });
  chrome.runtime.sendMessage({ type: "PING_SERVER" }).catch(() => {}); // sunucuya hemen "çalışıyorum" de
  try {
    await ensureContentScript(tab.id);
    await chrome.tabs.sendMessage(tab.id, { type: "START" });
  } catch (e) {
    $("status").textContent = "Sayfaya bağlanılamadı: " + e.message + " — Amazon sekmesini yenileyip tekrar dene.";
  }
});

$("stop").addEventListener("click", () => store.set({ running: false }));

$("reset").addEventListener("click", async () => {
  if (((await store.get("mode")).mode || "collector") !== "collector") return; // popup-product.js
  const s = await store.get(["round", "serverUrl", "ideas"]);
  const round = s.round || [];
  const msg = round.length
    ? `Bu turdaki ${round.length} kelime bırakılsın mı?` + ((s.serverUrl || "").trim()
      ? " (Sunucu bu kelimeleri bir süre sonra tekrar dağıtır.)"
      : " (Yerel listenin başına geri eklenir.)")
    : "Tur sıfırlansın mı?";
  if (!confirm(msg)) return;
  const update = { running: false, round: [], phase: "fetch", page: 1, resumeAt: null };
  if (!(s.serverUrl || "").trim()) update.ideas = round.map(r => r.keyword).concat(s.ideas || []);
  await store.set(update);
});

$("flush").addEventListener("click", async () => {
  const { outbox = [], stats = {} } = await store.get(["outbox", "stats"]);
  const left = [];
  for (const item of outbox) {
    const r = await chrome.runtime.sendMessage({ type: "SEND_RESULTS", id: item.id, payload: item.payload });
    if (r && r.ok) {
      stats.sentKeywords = (stats.sentKeywords || 0) + 1;
      stats.sentAsins = (stats.sentAsins || 0) + item.payload.asins.length;
    } else left.push(item);
  }
  await store.set({ outbox: left, stats });
  $("status").textContent = left.length ? `${left.length} kelime hâlâ gönderilemedi.` : "Bekleyen tüm sonuçlar gönderildi.";
});

$("clear").addEventListener("click", async () => {
  const { outbox = [] } = await store.get("outbox");
  const warn = outbox.length ? ` Sunucuya henüz gönderilemeyen ${outbox.length} kelimenin sonuçları da silinecek.` : "";
  if (!confirm("Yerelde duran tüm ASIN'ler silinsin mi?" + warn)) return;
  await store.set({ results: {}, outbox: [] });
});

const csvCell = (v) => { const s = String(v ?? ""); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

$("csv").addEventListener("click", async () => {
  const rows = localRows(await store.get(["results", "outbox"]));
  if (!rows.length) { $("status").textContent = "Yerelde ASIN yok."; return; }
  const cols = ["keyword", "asin", "title", "brand", "brand_source", "amazon_brand", "prime", "prime_signals", "price", "list_price", "currency",
    "discount_pct", "price_per_unit", "other_offers_from", "rating", "review_count", "bought_past_month", "badges", "best_seller",
    "amazons_choice", "overall_pick", "limited_deal", "climate_pledge", "small_business", "new_release", "coupon", "stock_text",
    "free_delivery", "delivery_text", "variations_text", "image", "image_large", "url", "page", "position", "sponsored", "scanned_at"];
  const fmt = (v) => Array.isArray(v) ? v.join(" | ") : (v === true ? "evet" : v === false ? "hayir" : v);
  const lines = [cols.join(",")].concat(rows.map(r => cols.map(c => csvCell(fmt(r[c]))).join(",")));
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `amazon-asinler-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

async function copy(list, label) {
  await navigator.clipboard.writeText(list.join("\n"));
  $("status").textContent = `${list.length} ${label} panoya kopyalandı.`;
}
$("copyAsins").addEventListener("click", async () => {
  const rows = localRows(await store.get(["results", "outbox"]));
  copy([...new Set(rows.map(r => r.asin))], "ASIN");
});
$("copyLinks").addEventListener("click", async () => {
  const rows = localRows(await store.get(["results", "outbox"]));
  const seen = new Set(); const links = [];
  for (const r of rows) if (!seen.has(r.asin)) { seen.add(r.asin); links.push(r.url); }
  copy(links, "link");
});

store.onChanged ? store.onChanged.addListener(refresh) : chrome.storage.onChanged.addListener(refresh);
setInterval(refresh, 1000);
load();
$("ver").textContent = "v" + chrome.runtime.getManifest().version;

// Bu eklentinin Lean'deki adı — Kaptan Paneli'ndeki kartla eşleşir.
function showSvcName(name) {
  const el = $("svcName");
  if (!el) return;
  if (name) { el.textContent = "Bu eklenti: " + name; el.style.display = "block"; }
  else el.style.display = "none";
}
store.get(["serviceName", "serverUrl", "apiKey"]).then(async (s) => {
  showSvcName(s.serviceName);
  if (!s.serverUrl || !s.apiKey) return;
  const r = await chrome.runtime.sendMessage({ type: "PING_SERVER" }).catch(() => null);
  if (r && r.ok) showSvcName(r.data && r.data.name);
});
