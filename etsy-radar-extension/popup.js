"use strict";
const keyInput = document.getElementById("key");
const statusEl = document.getElementById("status");
document.getElementById("save").addEventListener("click", async () => {
  const key = keyInput.value.trim();
  await chrome.runtime.sendMessage({ type: "SAVE_KEY", key });
  keyInput.value = ""; await refresh();
});
document.getElementById("start").addEventListener("click", () => chrome.runtime.sendMessage({ type: "START" }));
document.getElementById("stop").addEventListener("click", () => chrome.runtime.sendMessage({ type: "STOP" }));
async function refresh() {
  const s = await chrome.storage.local.get(["running", "blocked", "searchesToday", "shopsToday", "listingsToday", "matchesToday", "lastError"]);
  statusEl.classList.toggle("error", !!s.lastError);
  statusEl.textContent = `${s.running ? "Çalışıyor" : "Durduruldu"}${s.blocked && s.lastError ? ` — ${s.lastError}` : ""}\nBugün: ${s.searchesToday || 0} arama, ${s.shopsToday || 0} mağaza, ${s.listingsToday || 0} ilan, ${s.matchesToday || 0} benzer arama${s.lastError && !s.blocked ? `\nSon hata: ${s.lastError}` : ""}`;
}
refresh();
chrome.storage.onChanged.addListener(refresh);
