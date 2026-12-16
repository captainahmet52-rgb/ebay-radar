// @ts-nocheck
// Mağaza ve Lean anahtarı kullanıcı tarafından kaydedilir.
const clientIdInput = document.getElementById("clientId");
const leanKeyInput = document.getElementById("leanKey");
const saveLeanKeyBtn = document.getElementById("saveLeanKey");
const saveBtn = document.getElementById("saveClientId");
const enabledToggle = document.getElementById("enabledToggle");
const runNowBtn = document.getElementById("runNow");
const statusEl = document.getElementById("status");
const statusDot = document.getElementById("statusDot");
const activeProductEl = document.getElementById("activeProduct");
const activeProductThumbEl = document.getElementById("activeProductThumb");
const activeProductTitleEl = document.getElementById("activeProductTitle");
function fmtTime(ts) {
    if (!ts)
        return "—";
    return new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}
function setStatus(html, type = "idle") {
    statusEl.innerHTML = html;
    statusDot.className = "status-dot";
    if (type === "ok")
        statusDot.classList.add("green");
    else if (type === "error")
        statusDot.classList.add("red");
    else if (type === "running")
        statusDot.classList.add("yellow");
}
function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}
function setRunning(running) {
    runNowBtn.classList.toggle("loading", running);
    runNowBtn.disabled = running;
    runNowBtn.innerHTML = running
        ? '<div class="spinner"></div><span>Çalışıyor...</span>'
        : '<span class="run-icon">▶</span><span>Şimdi Çalıştır</span>';
}
function renderActiveProduct(isActive, data) {
    if (!isActive || !data) {
        activeProductEl.classList.remove("visible");
        return;
    }
    activeProductEl.classList.add("visible");
    activeProductTitleEl.textContent = data.title || "";
    const thumb = document.getElementById("activeProductThumb");
    if (data.image_1_url && thumb) {
        thumb.outerHTML = `<img id="activeProductThumb" class="last-product-thumb" src="${data.image_1_url}" alt="" />`;
    }
}
function getState() {
    return new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: "GET_STATE" }, (res) => resolve(res));
    });
}
async function refreshUI() {
    const res = await getState();
    if (!res || !res.ok) {
        setStatus('<span class="err">Durum okunamadı.</span>', "error");
        return;
    }
    clientIdInput.value = res.etsyFlowClientId || "";
    leanKeyInput.value = res.etsyFlowLeanKey || "";
    enabledToggle.checked = !!res.etsyFlowEnabled;
    const isRunning = !!res.etsyFlowActive;
    setRunning(isRunning);
    const clientId = res.etsyFlowClientId || "";
    const lastResult = res.etsyFlowLastResult || "";
    const lastError = res.etsyFlowLastError || "";
    const lastRun = fmtTime(res.etsyFlowLastRun);
    let type = "idle";
    let lines = [];
    if (!clientId) {
        lines.push('<span class="warn">⚠ Client ID girilmemiş</span>');
        type = "error";
    }
    else if (isRunning) {
        lines.push('<span class="warn">⏳ Yükleme devam ediyor...</span>');
        type = "running";
    }
    else if (lastError) {
        lines.push(`<span class="err">✗ ${escapeHtml(lastError)}</span>`);
        type = "error";
    }
    else if (lastResult) {
        lines.push(`<span class="ok">✓ ${escapeHtml(lastResult)}</span>`);
        type = "ok";
    }
    if (lastRun !== "—")
        lines.push(`<b>Son çalışma:</b> ${lastRun}`);
    lines.push(`<b>Auto:</b> ${res.etsyFlowEnabled ? '<span class="ok">Açık</span>' : 'Kapalı'}`);
    if (clientId)
        lines.push(`<b>Client ID:</b> ${escapeHtml(clientId)}`);
    setStatus(lines.join("\n"), type);
    renderActiveProduct(isRunning, res.etsyFlowListingData);
}
saveBtn.addEventListener("click", () => {
    const clientId = clientIdInput.value.trim();
    if (!clientId) {
        setStatus('<span class="err">Client ID boş olamaz.</span>', "error");
        return;
    }
    saveBtn.textContent = "...";
    chrome.runtime.sendMessage({ type: "SAVE_CLIENT_ID", clientId }, (res) => {
        saveBtn.textContent = "Kaydet";
        if (!res || !res.ok) {
            setStatus(`<span class="err">Kaydetme hatası: ${escapeHtml(res?.error || "Bilinmeyen")}</span>`, "error");
            return;
        }
        setStatus('<span class="ok">✓ Client ID kaydedildi.</span>', "ok");
        setTimeout(refreshUI, 800);
    });
});
saveLeanKeyBtn.addEventListener("click", () => {
    const key = leanKeyInput.value.trim();
    if (!/^lak_[A-Za-z0-9_-]{32}$/.test(key)) {
        setStatus('<span class="err">Lean anahtarı geçersiz.</span>', "error");
        return;
    }
    chrome.runtime.sendMessage({ type: "SAVE_LEAN_KEY", key }, (res) => {
        if (!res?.ok)
            return setStatus('<span class="err">Anahtar kaydedilemedi.</span>', "error");
        setStatus('<span class="ok">Lean anahtarı kaydedildi.</span>', "ok");
        setTimeout(refreshUI, 800);
    });
});
enabledToggle.addEventListener("change", () => {
    chrome.runtime.sendMessage({ type: "SET_ENABLED", enabled: enabledToggle.checked }, (res) => {
        if (!res || !res.ok) {
            setStatus(`<span class="err">Toggle hatası: ${escapeHtml(res?.error || "Bilinmeyen")}</span>`, "error");
            return;
        }
        refreshUI();
    });
});
runNowBtn.addEventListener("click", () => {
    if (runNowBtn.disabled)
        return;
    setRunning(true);
    setStatus('<span class="warn">⏳ Başlatılıyor...</span>', "running");
    chrome.runtime.sendMessage({ type: "RUN_NOW" }, (res) => {
        if (!res || !res.ok) {
            setRunning(false);
            setStatus(`<span class="err">✗ ${escapeHtml(res?.error || "Bilinmeyen hata")}</span>`, "error");
            return;
        }
        setTimeout(refreshUI, 800);
        setTimeout(refreshUI, 3000);
    });
});
refreshUI();
setInterval(refreshUI, 5000);
