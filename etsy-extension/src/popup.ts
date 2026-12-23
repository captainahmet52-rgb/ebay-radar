// @ts-nocheck
// Mağaza ve Lean anahtarı kullanıcı tarafından kaydedilir.
interface ListingData {
  title?: string;
  image_1_url?: string;
}

interface ExtensionState {
  ok?: boolean;
  error?: string;
  etsyFlowClientId?: string;
  etsyFlowLeanKey?: string;
  etsyFlowEnabled?: boolean;
  etsyFlowActive?: boolean;
  etsyFlowLastResult?: string;
  etsyFlowLastError?: string;
  etsyFlowLastRun?: number | string;
  etsyFlowListingData?: ListingData | null;
}

type StatusType = "idle" | "ok" | "error" | "running";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Eksik arayüz öğesi: ${id}`);
  return element as T;
}

const clientIdInput = byId<HTMLInputElement>("clientId");
const leanKeyInput = byId<HTMLInputElement>("leanKey");
const saveLeanKeyBtn = byId<HTMLButtonElement>("saveLeanKey");
const saveBtn = byId<HTMLButtonElement>("saveClientId");
const enabledToggle = byId<HTMLInputElement>("enabledToggle");
const runNowBtn = byId<HTMLButtonElement>("runNow");
const runLabel = byId<HTMLSpanElement>("runLabel");
const statusEl = byId<HTMLSpanElement>("status");
const statusDot = byId<HTMLSpanElement>("statusDot");
const activeProductEl = byId<HTMLDivElement>("activeProduct");
const activeProductThumbEl = byId<HTMLDivElement>("activeProductThumb");
const activeProductTitleEl = byId<HTMLParagraphElement>("activeProductTitle");
const lastRunEl = byId<HTMLParagraphElement>("lastRun");
const stateLabel = byId<HTMLSpanElement>("stateLabel");
const settings = byId<HTMLDetailsElement>("settings");
const version = byId<HTMLSpanElement>("version");
version.textContent = `v${chrome.runtime.getManifest().version}`;
let settingsTouched = false;

function fmtTime(ts: number | string | undefined): string {
  if (!ts) return "—";
  const date = new Date(ts);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

function setStatus(message: string, type: StatusType = "idle"): void {
  const normalized = message.toLowerCase();
  const readableMessage = /\b401\b|unauthorized|invalid.*key/.test(normalized)
    ? "Lean anahtarı geçersiz ya da yenilenmiş. Panelden yeni anahtar alıp buraya yapıştır."
    : /network|fetch failed|failed to fetch|econn|internet|siteye ulaşılamadı/.test(normalized)
      ? "Siteye ulaşılamadı, internetini kontrol et."
      : message;
  statusEl.textContent = type === "error" ? readableMessage : "Bağlı";
  statusDot.className = "status-dot";
  stateLabel.className = "state-label";
  if (type === "ok") statusDot.classList.add("green");
  if (type === "error") { statusDot.classList.add("red"); stateLabel.classList.add("is-error"); stateLabel.textContent = "Hata"; }
  if (type === "running") { statusDot.classList.add("yellow"); stateLabel.classList.add("is-loading"); stateLabel.textContent = "Yükleniyor"; }
}

function setRunning(running: boolean): void {
  runNowBtn.disabled = running;
  runNowBtn.classList.toggle("loading", running);
  runLabel.textContent = running ? "Yükleniyor…" : "Şimdi yükle";
}

function renderActiveProduct(isActive: boolean, data: ListingData | null | undefined): void {
  activeProductEl.classList.toggle("visible", Boolean(isActive && data));
  activeProductTitleEl.textContent = isActive && data ? data.title || "Ürün bilgisi alınıyor" : "Bekleyen ürün yok";
  activeProductThumbEl.replaceChildren();
  if (isActive && data?.image_1_url) {
    const image = document.createElement("img");
    image.src = data.image_1_url;
    image.alt = "";
    activeProductThumbEl.append(image);
  }
}

function getState(): Promise<ExtensionState | undefined> {
  return new Promise((resolve) => chrome.runtime.sendMessage({ type: "GET_STATE" }, (res: ExtensionState | undefined) => resolve(res)));
}

async function refreshUI(): Promise<void> {
  const res = await getState();
  if (!res?.ok) { setStatus("Durum okunamadı.", "error"); return; }
  clientIdInput.value = res.etsyFlowClientId || "";
  leanKeyInput.value = res.etsyFlowLeanKey || "";
  enabledToggle.checked = Boolean(res.etsyFlowEnabled);
  if (!settingsTouched) settings.open = !res.etsyFlowClientId || !res.etsyFlowLeanKey;
  const isRunning = Boolean(res.etsyFlowActive);
  setRunning(isRunning);
  lastRunEl.textContent = `Son çalışma: ${fmtTime(res.etsyFlowLastRun)}`;
  if (!res.etsyFlowClientId) {
    setStatus("Mağaza kimliği eksik", "error");
    stateLabel.textContent = "Ayar bekleniyor";
  } else if (!res.etsyFlowLeanKey) {
    setStatus("Lean anahtarı eksik", "error");
    stateLabel.textContent = "Ayar bekleniyor";
  } else if (res.etsyFlowLastError) setStatus(res.etsyFlowLastError, "error");
  else if (isRunning) setStatus("Bağlı", "running");
  else { setStatus("Bağlı", "ok"); stateLabel.textContent = "Hazır"; }
  renderActiveProduct(isRunning, res.etsyFlowListingData);
}

saveBtn.addEventListener("click", () => {
  const clientId = clientIdInput.value.trim();
  if (!clientId) { setStatus("Mağaza kimliği boş olamaz.", "error"); return; }
  saveBtn.textContent = "…";
  chrome.runtime.sendMessage({ type: "SAVE_CLIENT_ID", clientId }, (res: ExtensionState | undefined) => {
    saveBtn.textContent = "Kaydet";
    if (!res?.ok) { setStatus(`Kaydedilemedi: ${res?.error || "Bilinmeyen hata"}`, "error"); return; }
    setStatus("Mağaza kimliği kaydedildi.", "ok");
    setTimeout(refreshUI, 800);
  });
});

settings.querySelector("summary")?.addEventListener("click", () => {
  settingsTouched = true;
});

saveLeanKeyBtn.addEventListener("click", () => {
  const key = leanKeyInput.value.trim();
  if (!/^lak_[A-Za-z0-9_-]{32}$/.test(key)) { setStatus("Lean anahtarı geçersiz.", "error"); return; }
  chrome.runtime.sendMessage({ type: "SAVE_LEAN_KEY", key }, (res: ExtensionState | undefined) => {
    if (!res?.ok) { setStatus("Anahtar kaydedilemedi.", "error"); return; }
    setStatus("Lean anahtarı kaydedildi.", "ok");
    setTimeout(refreshUI, 800);
  });
});

enabledToggle.addEventListener("change", () => {
  chrome.runtime.sendMessage({ type: "SET_ENABLED", enabled: enabledToggle.checked }, (res: ExtensionState | undefined) => {
    if (!res?.ok) { setStatus(`Ayar kaydedilemedi: ${res?.error || "Bilinmeyen hata"}`, "error"); return; }
    void refreshUI();
  });
});

runNowBtn.addEventListener("click", () => {
  if (runNowBtn.disabled) return;
  setRunning(true);
  setStatus("Yükleme başlatılıyor.", "running");
  chrome.runtime.sendMessage({ type: "RUN_NOW" }, (res: ExtensionState | undefined) => {
    if (!res?.ok) { setRunning(false); setStatus(res?.error || "Yükleme başlatılamadı.", "error"); return; }
    setTimeout(refreshUI, 800);
    setTimeout(refreshUI, 3000);
  });
});

void refreshUI();
setInterval(refreshUI, 5000);
