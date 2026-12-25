const $ = (id) => document.getElementById(id);
const version = chrome.runtime.getManifest().version;
$("ver").textContent = version;
async function show() {
  const s = await chrome.storage.local.get(["key", "name", "running", "status", "logs"]);
  $("key").placeholder = s.key ? `Kayıtlı: ${s.key.slice(0, 8)}…` : "Anahtar (lean_scan_…)";
  $("name").textContent = s.name || (s.key ? "Bağlanmadı" : "Anahtar yok");
  $("status").textContent = `${s.running ? "Çalışıyor" : "Durdu"} · ${s.status || "—"}`;
  $("logs").textContent = (s.logs || []).join("\n") || "Henüz arama yok.";
  $("start").disabled = !s.key;
}
$("save").onclick = async () => {
  const key = $("key").value.trim();
  if (!/^lean_scan_[A-Za-z0-9_-]{20,}$/.test(key)) { $("status").textContent = "Anahtar lean_scan_ ile başlamalı; panelden tamamını kopyala."; return; }
  await chrome.storage.local.set({ key, name: "" });
  $("key").value = "";
  show();
};
$("start").onclick = () => chrome.runtime.sendMessage({ type: "start" }).then(show);
$("stop").onclick = () => chrome.runtime.sendMessage({ type: "stop" }).then(show);
show();
setInterval(show, 1500);
