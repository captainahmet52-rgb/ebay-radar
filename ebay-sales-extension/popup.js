// Popup: anahtar, başlat/durdur, durum. Veri yalnız textContent ile basılır.
const $ = (id) => document.getElementById(id);
const KEY_RE = /^lean_scan_[A-Za-z0-9_-]{20,}$/;
const utcDay = () => new Date().toISOString().slice(0, 10);

function render(s) {
  $("keyInfo").textContent = s.keyHint ? "Kayıtlı anahtar: …" + s.keyHint : "Anahtar kayıtlı değil";
  const warn = s.loginNeeded ? "eBay girişi gerekli" : s.verifyHold ? "eBay doğrulaması bekleniyor" : "";
  $("warn").textContent = warn;
  $("cleared").hidden = !s.verifyHold;
  $("status").textContent = (s.running ? "Çalışıyor — " : "Durdu — ") + (s.statusText || "hazır");
  $("start").disabled = Boolean(s.running);
  $("stop").disabled = !s.running;
  $("count").textContent = "Bugün okunan: " + (s.countDay === utcDay() ? s.countToday || 0 : 0) + " / 300" + (s.agentName ? " · " + s.agentName : "");
  const list = $("events");
  list.textContent = "";
  for (const e of s.events || []) {
    const li = document.createElement("li");
    li.textContent = new Date(e.t).toLocaleTimeString("tr-TR") + " — " + e.text;
    list.appendChild(li);
  }
}

const KEYS = ["keyHint", "running", "statusText", "loginNeeded", "verifyHold", "countDay", "countToday", "agentName", "events"];
const refresh = () => chrome.storage.local.get(KEYS).then(render);
chrome.storage.onChanged.addListener((_c, area) => area === "local" && refresh());
refresh();

async function send(type) {
  const r = await chrome.runtime.sendMessage({ type });
  if (!r || !r.ok) $("warn").textContent = (r && r.error) || "İşlem yapılamadı";
}

$("save").addEventListener("click", async () => {
  const key = $("key").value.trim();
  if (!KEY_RE.test(key)) {
    $("warn").textContent = "Anahtar lean_scan_ ile başlamalı";
    return;
  }
  await chrome.storage.local.set({ apiKey: key, keyHint: key.slice(-4) });
  $("key").value = ""; // tam anahtar ekranda kalmaz
  $("warn").textContent = "";
});
$("start").addEventListener("click", () => send("START"));
$("stop").addEventListener("click", () => send("STOP"));
$("cleared").addEventListener("click", () => send("CLEARED"));
