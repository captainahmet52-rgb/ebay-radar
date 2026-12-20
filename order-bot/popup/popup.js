// Sipariş botu — ayar penceresi
const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = "bot_settings";

const bg = (msg) =>
  new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false })));

function setMsg(text, ok = true) {
  $("msg").textContent = text;
  $("msg").style.color = ok ? "" : "#f87171";
}

const timeText = (ms) =>
  new Date(ms).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

async function loadSettings() {
  const d = await chrome.storage.local.get(SETTINGS_KEY);
  const s = { apiBase: "https://leanautomation.pro", token: "", enabled: false, market: "", ...(d[SETTINGS_KEY] || {}) };
  $("market").value = s.market === "US" || s.market === "UK" ? s.market : "";
  $("token").value = s.token;
  $("apiBase").value = s.apiBase;
  $("enabled").checked = s.enabled;
  $("status").textContent = !$("market").value ? "Ülke seç" : s.enabled && s.token ? `Çalışıyor (${$("market").value})` : "Kapalı";
}

async function loadState() {
  const r = await bg({ action: "BOT_STATE" });
  if (!r.ok) return;
  const t = r.task;
  const parts = [];
  if (t) parts.push(`Şu an: ${(t.title || t.asin || "").slice(0, 40)} → ${t.shipTo?.name ?? ""} (${t.step})`);
  else parts.push("Şu an sipariş yok");
  const last = r.lastScan;
  if (r.scanning) parts.push("Takip taraması sürüyor…");
  else if (last?.error) parts.push(`Son tarama hata: ${last.error}`);
  else if (last?.at) parts.push(`Son tarama ${timeText(Date.parse(last.at))}: ${last.scanned} okundu, ${last.trackingSent} takip${last.photosSaved ? `, ${last.photosSaved} teslim fotoğrafı` : ""}`);
  const h = r.lastHunt;
  if (h?.at) parts.push(`Kayıp avı ${timeText(Date.parse(h.at))}: ${h.searched} arandı, ${h.found} bulundu${h.missing ? `, ${h.missing} yok` : ""}${h.error ? ` (durdu: ${h.error})` : ""}`);
  $("taskLine").textContent = parts.join(" · ");

  const box = $("log");
  box.replaceChildren();
  for (const l of (r.log || []).slice(0, 12)) {
    const p = document.createElement("p");
    p.className = "log-line";
    p.textContent = `${timeText(l.at)} — ${l.text}`;
    box.appendChild(p);
  }
}

$("save").addEventListener("click", async () => {
  const token = $("token").value.trim();
  const apiBase = ($("apiBase").value.trim() || "https://leanautomation.pro").replace(/\/$/, "");
  if (token && !/^lean_ext_[A-Za-z0-9_-]{20,}$/.test(token)) return setMsg("Anahtar biçimi hatalı", false);
  const market = $("market").value;
  const saved = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
  if ($("enabled").checked && !market) return setMsg("Önce bu Chrome'un hangi Amazon hesabı olduğunu seç (US / UK)", false);
  // Sipariş sürerken ülke değişmez (yarım kalan sipariş yanlış hesaba kayar)
  if ((saved.market || "") !== market && (await bg({ action: "BOT_STATE" })).task) {
    $("market").value = saved.market || "";
    return setMsg("Sipariş sürerken ülke değiştirilemez — görev bitince tekrar dene", false);
  }
  await chrome.storage.local.set({ [SETTINGS_KEY]: { token, apiBase, enabled: $("enabled").checked, market } });
  setMsg("Kaydedildi");
  await loadSettings();
  if ($("enabled").checked && token) {
    const r = await bg({ action: "BOT_TICK_NOW" });
    if (!r.ok) setMsg(r.error || "Panele bağlanılamadı", false);
  }
  await loadState();
});

$("scan").addEventListener("click", async () => {
  $("scan").disabled = true;
  setMsg("Takipler taranıyor…");
  const r = await bg({ action: "BOT_SCAN_NOW" });
  $("scan").disabled = false;
  if (r.ok) setMsg(`${r.scanned} sipariş okundu · ${r.trackingSent} takip yüklendi`);
  else setMsg(r.error || "Tarama başarısız", false);
  await loadState();
});

$("hunt").addEventListener("click", async () => {
  $("hunt").disabled = true;
  setMsg("Kayıp siparişler aranıyor…");
  const r = await bg({ action: "BOT_HUNT_NOW" });
  $("hunt").disabled = false;
  if (r.ok) setMsg(`${r.searched} sipariş arandı · ${r.found} takip bulundu${r.error ? ` · durdu: ${r.error}` : ""}`);
  else setMsg(r.error || "Arama başarısız", false);
  await loadState();
});

loadSettings().then(loadState);
