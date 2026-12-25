// @ts-nocheck
console.log("[EtsyFlow] content-script loaded on", window.location.href);
// Lean API'den gelen son ürün verisini sayfa geçişlerinde hafızada tut.
let lastListingData = null;
// 🔒 Sayfa içinde tekrar tekrar tetiklenmesini engelle
if (typeof window.__etsyFlowBusy === "undefined")
    window.__etsyFlowBusy = false;
if (typeof window.__etsyFlowFillingForm === "undefined")
    window.__etsyFlowFillingForm = false;
if (typeof window.__etsyFlowRunning === "undefined")
    window.__etsyFlowRunning = false;
/* ============================================
   GENEL YARDIMCILAR
============================================ */
function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function waitHuman(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}
function fillInput(el, value) {
    if (!el)
        return;
    el.focus();
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
}
async function typeTextSlow(el, text) {
    if (!el)
        return;
    const value = text || "";
    el.focus();
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    for (const ch of value) {
        el.value += ch;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(randomInt(8, 20));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
}
// Gerçekten görünür mü? (boyut > 0 ve DOM'da)
function isReallyVisible(el) {
    if (!el)
        return false;
    if (el.offsetParent === null)
        return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
}
// Genel görünürlük kontrolü
function isVisible(el) {
    if (!el)
        return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== "hidden" &&
        style.display !== "none" &&
        style.opacity !== "0");
}
// Daha "güçlü" click – bazı React formlarında lazım
function strongClick(el) {
    if (!el)
        return;
    ["pointerdown", "mousedown", "mouseup", "click"].forEach((type) => {
        el.dispatchEvent(new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            view: window,
        }));
    });
}
// İnsan click simülasyonu
function humanClick(el) {
    if (!el)
        return false;
    el.scrollIntoView({ block: "center" });
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };
    el.dispatchEvent(new MouseEvent("mouseover", opts));
    el.dispatchEvent(new MouseEvent("mousemove", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.dispatchEvent(new MouseEvent("click", opts));
    return true;
}
function getVisibleButtons() {
    return Array.from(document.querySelectorAll("button")).filter((btn) => isReallyVisible(btn));
}
async function clickButtonByTextExact(text, logLabel) {
    const btn = getVisibleButtons().find((b) => b.textContent && b.textContent.trim() === text);
    if (!btn) {
        console.warn(`[EtsyFlow] Button "${text}" not found (${logLabel}).`);
        return false;
    }
    console.log(`[EtsyFlow] Clicking button by text "${text}" (${logLabel}).`);
    btn.scrollIntoView({ block: "center" });
    strongClick(btn);
    await wait(800);
    return true;
}
async function clickButtonByTestIdPrefix(prefix, logLabel) {
    const btn = Array.from(document.querySelectorAll('button[data-testid]')).find((b) => b.dataset.testid && b.dataset.testid.startsWith(prefix) && isReallyVisible(b));
    if (!btn) {
        console.warn(`[EtsyFlow] Button with data-testid^="${prefix}" not found (${logLabel}).`);
        return false;
    }
    console.log(`[EtsyFlow] Clicking button by data-testid^="${prefix}" (${logLabel}).`);
    btn.scrollIntoView({ block: "center" });
    strongClick(btn);
    await wait(800);
    return true;
}
async function clickButtonBySelector(selector, logLabel) {
    const btn = document.querySelector(selector);
    if (!btn || !isReallyVisible(btn)) {
        console.warn(`[EtsyFlow] Button "${selector}" not visible / not found (${logLabel}).`);
        return false;
    }
    console.log(`[EtsyFlow] Clicking button via selector "${selector}" (${logLabel}).`);
    btn.scrollIntoView({ block: "center" });
    strongClick(btn);
    await wait(800);
    return true;
}
function pressEnter(el) {
    if (!el)
        return;
    ["keydown", "keypress", "keyup"].forEach((type) => {
        el.dispatchEvent(new KeyboardEvent(type, {
            bubbles: true,
            cancelable: true,
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
        }));
    });
}
async function waitForSelectorVisible(selector, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const els = Array.from(document.querySelectorAll(selector));
        const vis = els.find(isVisible);
        if (vis)
            return vis;
        await wait(200);
    }
    return null;
}
async function waitForAnySelector(selectors, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (el && isReallyVisible(el))
                return el;
        }
        await wait(250);
    }
    return null;
}
/* ================================
   BASE64 IMAGE HELPERS
================================== */
function base64ToFile(base64, filename) {
    try {
        let mime = "image/jpeg";
        let b64 = base64;
        if (typeof b64 !== "string")
            b64 = String(b64 || "");
        b64 = b64.trim().replace(/\s+/g, "");
        if (b64.startsWith("data:")) {
            const parts = b64.split(",");
            const meta = parts[0] || "";
            b64 = parts[1] || "";
            const match = meta.match(/data:(.*?);base64/i);
            if (match && match[1])
                mime = match[1];
        }
        const byteString = atob(b64);
        const ab = new ArrayBuffer(byteString.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteString.length; i++)
            ia[i] = byteString.charCodeAt(i);
        const blob = new Blob([ab], { type: mime });
        const ext = (mime.split("/")[1] || "jpg").replace("jpeg", "jpg");
        const fixedName = filename.includes(".") ? filename : `${filename}.${ext}`;
        return new File([blob], fixedName, { type: blob.type });
    }
    catch (e) {
        console.warn("[EtsyFlow] base64ToFile failed:", e);
        return null;
    }
}
async function uploadBase64Images(listingData) {
    try {
        const input = document.querySelector('input[type="file"][multiple]') ||
            document.querySelector('input[type="file"]');
        if (!input) {
            console.warn("[EtsyFlow] file input not found for Base64 upload");
            return false;
        }
        const fields = [listingData?.image_1_base64, listingData?.image_2_base64, listingData?.image_3_base64];
        const files = [];
        for (let i = 0; i < fields.length; i++) {
            const b64 = fields[i];
            if (!b64)
                continue;
            const file = base64ToFile(b64, `etsy_base64_${Date.now()}_${i + 1}`);
            if (file)
                files.push(file);
            await waitHuman(150);
        }
        if (!files.length) {
            console.warn("[EtsyFlow] No Base64 files created from listingData.");
            return false;
        }
        const dt = new DataTransfer();
        files.forEach((f) => dt.items.add(f));
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        console.log("[EtsyFlow] Base64 Upload triggered. files=", files.map((f) => f.name));
        return true;
    }
    catch (e) {
        console.warn("[EtsyFlow] uploadBase64Images failed:", e);
        return false;
    }
}
/* ================================
   URL IMAGE HELPERS (fallback)
================================== */
async function urlToFile(url) {
    try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok)
            throw new Error(`Görsel HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob.type.startsWith("image/") || !blob.size)
            throw new Error("Geçersiz görsel yanıtı");
        const mime = blob.type || "image/jpeg";
        const ext = (mime.split("/")[1] || "jpg").replace("jpeg", "jpg");
        const name = `etsy_${Date.now()}_${Math.random().toString(16).slice(2)}.${ext}`;
        return new File([blob], name, { type: mime });
    }
    catch (e) {
        console.warn("[EtsyFlow] urlToFile failed:", url, e);
        return null;
    }
}
async function uploadImages(urls) {
    const input = document.querySelector('input[type="file"][multiple]') ||
        document.querySelector('input[type="file"]');
    if (!input) {
        console.warn("[EtsyFlow] file input not found");
        return false;
    }
    const files = [];
    for (const url of urls) {
        const file = await urlToFile(url);
        if (file)
            files.push(file);
        await waitHuman(250);
    }
    if (files.length !== urls.length) {
        console.warn("[EtsyFlow] One or more product images could not be downloaded.");
        return false;
    }
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    console.log("[EtsyFlow] URL Upload triggered. files=", files.map((f) => f.name));
    return true;
}
function listingImageUrls(data) {
    if (Array.isArray(data?.image_urls) && data.image_urls.length)
        return data.image_urls.filter(Boolean);
    return [data?.image_1_url, data?.image_2_url, data?.image_3_url].filter(Boolean);
}
/* ============================================
   RADIO/WIZARD HELPERS (Eski UI için)
============================================ */
function clickRadioByLabelText(dialog, name, labelTextExact, logLabel) {
    const visibleLabels = Array.from(dialog.querySelectorAll("label")).filter((l) => {
        if (!l.textContent)
            return false;
        const text = l.textContent.trim();
        if (text !== labelTextExact)
            return false;
        return isReallyVisible(l);
    });
    if (!visibleLabels.length) {
        console.warn(`[EtsyFlow] No VISIBLE label found with text "${labelTextExact}" for ${logLabel}.`);
        return false;
    }
    const targetLabel = visibleLabels[0];
    const forId = targetLabel.getAttribute("for");
    let input = null;
    if (forId)
        input = dialog.querySelector(`#${forId}`);
    if (!input)
        input = targetLabel.querySelector(`input[name="${name}"]`);
    if (!input) {
        console.warn(`[EtsyFlow] No input found for VISIBLE label "${labelTextExact}" (${logLabel}).`);
        return false;
    }
    if (!isReallyVisible(input)) {
        console.warn(`[EtsyFlow] Input for "${labelTextExact}" is not really visible, skipping.`);
        return false;
    }
    const card = input.closest('[data-clg-id="WtCheckable"]') || input.closest("label") || input;
    console.log(`[EtsyFlow] Clicking ${logLabel} by VISIBLE label text "${labelTextExact}" (id=${input.id}).`);
    card.scrollIntoView({ block: "center" });
    strongClick(card);
    setTimeout(() => {
        strongClick(input);
        input.focus();
        input.checked = true;
        ["input", "change", "click"].forEach((ev) => {
            input.dispatchEvent(new Event(ev, { bubbles: true }));
        });
        console.log(`[EtsyFlow] ${logLabel} after sequence, checked=`, input.checked);
    }, 80);
    return true;
}
function clickFirstVisibleRadio(dialog, name, logLabel) {
    const visible = Array.from(dialog.querySelectorAll(`input[name="${name}"]`)).filter((el) => el.offsetParent !== null);
    if (!visible.length) {
        console.warn(`[EtsyFlow] No visible radio for ${logLabel} (name=${name}).`);
        return false;
    }
    const input = visible[0];
    const card = input.closest('[data-clg-id="WtCheckable"]') || input.closest("label") || input;
    const labelEl = card.querySelector("label");
    const text = labelEl ? labelEl.textContent.trim() : "(no label)";
    console.log(`[EtsyFlow] Clicking ${logLabel} via first visible radio:`, text);
    strongClick(card);
    strongClick(input);
    input.checked = true;
    ["input", "change", "click"].forEach((ev) => {
        input.dispatchEvent(new Event(ev, { bubbles: true }));
    });
    console.log(`[EtsyFlow] ${logLabel} (first visible) after click, checked=`, input.checked);
    return true;
}
/* ============================================
   ESKİ UI — FORM DOLDURMA
   (Çalışıyor — dokunma!)
============================================ */
/* ============================================
   VARİYASYON EKLEME (ortak — eski ve yeni UI)
============================================ */
async function addVariations(data) {
    if (!data || !data.variations)
        return false;
    // Eski ürünlerde variations alanı JSON string olabilir.
    let variations = data.variations;
    if (typeof variations === "string") {
        try {
            variations = JSON.parse(variations);
        }
        catch (e) {
            console.warn("[EtsyFlow] [VARIATION] variations string parse failed:", e);
            return false;
        }
    }
    const variationKey = Object.keys(variations)[0];
    if (!variationKey)
        return false;
    // İç variation objesi de string olabilir
    let variationData = variations[variationKey];
    if (typeof variationData === "string") {
        try {
            variationData = JSON.parse(variationData);
        }
        catch (e) {
            console.warn("[EtsyFlow] [VARIATION] variationData string parse failed:", e);
            return false;
        }
    }
    const variationName = variationData.variation_name || "Size";
    const variationOptions = variationData.variation_options || [];
    const variationPrices = variationData.variation_prices || [];
    console.log("[EtsyFlow] [VARIATION] Starting variation setup:", variationName, variationOptions, variationPrices);
    /* 1) "Add variation(s)" butonuna bas — yeni UI tekil, eski UI çoğul */
    const addVarBtn = Array.from(document.querySelectorAll("button")).find(b => isReallyVisible(b) && b.textContent.trim().includes("Add variation"));
    if (!addVarBtn) {
        console.warn("[EtsyFlow] [VARIATION] Add variations button not found.");
        return false;
    }
    addVarBtn.scrollIntoView({ block: "center" });
    strongClick(addVarBtn);
    await wait(1500);
    /* 2) "Create your own" butonuna bas */
    const createOwnBtn = Array.from(document.querySelectorAll("button")).find(b => isReallyVisible(b) && b.textContent.trim().includes("Create your own"));
    if (!createOwnBtn) {
        console.warn("[EtsyFlow] [VARIATION] Create your own button not found.");
        return false;
    }
    strongClick(createOwnBtn);
    await wait(1000);
    /* 3) Variation name yaz */
    const nameInput = document.querySelector("#le-unstructured-variation-name-input");
    if (nameInput) {
        fillInput(nameInput, variationName);
        await wait(400);
        console.log("[EtsyFlow] [VARIATION] Name filled:", variationName);
    }
    else {
        console.warn("[EtsyFlow] [VARIATION] Name input not found.");
    }
    /* 4) Her seçeneği yaz ve Add butonuna bas */
    for (const option of variationOptions) {
        const optionInput = document.querySelector("#le-unstructured-variation-option-input");
        // Add butonu her zaman option input'un aynı parent div'inde (le-variation-options-input)
        const addBtn = optionInput
            ? optionInput.closest("div")?.querySelector("button")
            : null;
        if (optionInput && addBtn) {
            fillInput(optionInput, String(option));
            await wait(300);
            addBtn.click();
            await wait(400);
            console.log("[EtsyFlow] [VARIATION] Option added:", option);
        }
        else {
            console.warn("[EtsyFlow] [VARIATION] Option input or Add button not found for option:", option);
        }
    }
    /* 5) "Done" butonuna bas */
    const doneBtn = Array.from(document.querySelectorAll("button")).find(b => isReallyVisible(b) && b.textContent.trim() === "Done");
    if (doneBtn) {
        doneBtn.click();
        await wait(2000); // DOM yeniden render için yeterli süre
        console.log("[EtsyFlow] [VARIATION] Done clicked.");
    }
    else {
        console.warn("[EtsyFlow] [VARIATION] Done button not found.");
    }
    /* 6) "Prices vary" toggle — label.wt-switch__toggle içinde "Prices vary" span'ı olan label'ı bul */
    const pricesVaryLabel = Array.from(document.querySelectorAll("label.wt-switch__toggle")).find(l => l.querySelector("span")?.textContent.trim() === "Prices vary");
    if (pricesVaryLabel) {
        pricesVaryLabel.click();
        await wait(800);
        console.log("[EtsyFlow] [VARIATION] Prices vary label clicked.");
    }
    else {
        console.warn("[EtsyFlow] [VARIATION] Prices vary label not found.");
    }
    /* 7) "Apply" butonu — getBoundingClientRect() ile ekranda gerçekten görünen olanı bul
          (offsetParent fixed elementlerde null olur, getBoundingClientRect() doğru çalışır) */
    await wait(300);
    let applyBtn = null;
    const applyDeadline = Date.now() + 6000;
    while (Date.now() < applyDeadline) {
        // Eski UI: overlay footer içinde; yeni UI: wt-btn--filled.
        const btn = Array.from(document.querySelectorAll('div.wt-overlay__footer__action button')).find(b => {
            if (b.textContent.trim() !== "Apply")
                return false;
            if (b.disabled || b.hasAttribute("disabled"))
                return false;
            const rect = b.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        }) ||
            Array.from(document.querySelectorAll('button.wt-btn--filled')).find(b => {
                if (b.textContent.trim() !== "Apply")
                    return false;
                if (b.disabled || b.hasAttribute("disabled"))
                    return false;
                const rect = b.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
            });
        if (btn) {
            applyBtn = btn;
            break;
        }
        await wait(200);
    }
    if (applyBtn) {
        applyBtn.click();
        await wait(2000);
        console.log("[EtsyFlow] [VARIATION] Apply clicked.");
    }
    else {
        console.warn("[EtsyFlow] [VARIATION] Apply button not found or still disabled.");
    }
    /* 8) Fiyat inputlarını sırayla doldur — name^="variations.tables." ile sadece varyasyon inputları */
    await wait(800);
    const priceInputs = Array.from(document.querySelectorAll("input[data-testid=\"price-input\"][name^=\"variations.tables.\"]"));
    for (let i = 0; i < priceInputs.length && i < variationPrices.length; i++) {
        priceInputs[i].scrollIntoView({ block: "center" });
        await wait(300);
        await typeTextSlow(priceInputs[i], String(variationPrices[i]));
        await wait(300);
        console.log("[EtsyFlow] [VARIATION] Price", i, "filled:", variationPrices[i]);
    }
    console.log("[EtsyFlow] [VARIATION] Variation setup complete.");
    return true;
}
/* ============================================
   ABD SHIPPING BOYUTLARI — Ortak Helper
   Sadece ABD hesaplarında çıkan ağırlık/boyut alanlarını doldurur.
   Alan yoksa sessizce geçer.
============================================ */
async function fillShippingDimensions() {
    const fields = [
        { selector: 'input#listing-weight-primary-input', value: "6" },
        { selector: 'input#listing-weight-secondary-input', value: "1" },
        { selector: 'input#shipping_item_dimension-itemLength', value: "6" },
        { selector: 'input#shipping_item_dimension-itemWidth', value: "6" },
        { selector: 'input#shipping_item_dimension-itemHeight', value: "6" },
    ];
    let filled = 0;
    for (const { selector, value } of fields) {
        const el = document.querySelector(selector);
        if (el && isReallyVisible(el)) {
            el.scrollIntoView({ block: "center" });
            await wait(200);
            await typeTextSlow(el, value);
            await wait(150);
            filled++;
        }
    }
    if (filled > 0) {
        console.log(`[EtsyFlow] Shipping dimensions filled (${filled} fields).`);
    }
    else {
        console.log("[EtsyFlow] No shipping dimension fields found (non-US account), skipping.");
    }
}
async function fillFinalListingForm(data) {
    if (window.__etsyFlowFillingForm === true) {
        console.log("[EtsyFlow] fillFinalListingForm skipped: already filling form.");
        return;
    }
    window.__etsyFlowFillingForm = true;
    console.log("[EtsyFlow] [OLD UI] Filling final listing form (sequential):", data || {});
    try {
        /* 1) TITLE */
        let titleInput = document.querySelector('input[name="title"]') ||
            document.querySelector('textarea[name="title"]') ||
            document.querySelector('input[id*="title"]') ||
            document.querySelector('textarea[id*="title"]') ||
            document.querySelector('input[placeholder*="title" i]') ||
            document.querySelector('textarea[placeholder*="title" i]') ||
            document.querySelector('input[aria-label*="title" i]') ||
            document.querySelector('textarea[aria-label*="title" i]');
        if (!titleInput)
            titleInput = document.querySelector('input[type="text"], textarea');
        if (titleInput) {
            titleInput.scrollIntoView({ block: "center" });
            await wait(250);
            await typeTextSlow(titleInput, (data && data.title) || "");
            console.log("[EtsyFlow] [OLD UI] Title filled");
            await wait(300);
        }
        else {
            console.warn("[EtsyFlow] [OLD UI] Title input not found");
        }
        await waitHuman(1200);
        /* IMAGES (Base64 öncelik, URL fallback) */
        const base64Images = [data?.image_1_base64, data?.image_2_base64, data?.image_3_base64].filter(Boolean);
        if (base64Images.length) {
            if (data && data.__imagesUploaded) {
                console.log("[EtsyFlow] [OLD UI] Base64 images already uploaded, skipping.");
            }
            else {
                console.log("[EtsyFlow] [OLD UI] Uploading Base64 images");
                const ok = await uploadBase64Images(data);
                if (!ok)
                    throw new Error("Ürün görselleri Etsy'ye eklenemedi.");
                try {
                    if (data)
                        data.__imagesUploaded = true;
                    if (lastListingData)
                        lastListingData.__imagesUploaded = true;
                }
                catch (_) { }
                await waitHuman(ok ? 4500 : 1500);
            }
        }
        else {
            const imageUrls = listingImageUrls(data);
            if (imageUrls.length) {
                console.log("[EtsyFlow] [OLD UI] Uploading images:", imageUrls);
                const ok = await uploadImages(imageUrls);
                if (!ok)
                    throw new Error("Ürün görselleri indirilemedi veya Etsy'ye eklenemedi.");
                await waitHuman(4500);
            }
            else {
                throw new Error("Üründe görsel yok.");
            }
        }
        /* 2) DESCRIPTION */
        const descTextarea = document.querySelector('textarea[name="description"]') ||
            document.querySelector('textarea[id*="description"]') ||
            document.querySelector('textarea[data-qa*="description"]');
        if (descTextarea) {
            descTextarea.scrollIntoView({ block: "center" });
            await wait(250);
            await typeTextSlow(descTextarea, (data && data.description) || "");
            console.log("[EtsyFlow] [OLD UI] Description filled");
            await wait(300);
        }
        else {
            console.warn("[EtsyFlow] [OLD UI] Description textarea not found");
        }
        /* 3) PRICE */
        const priceInput = document.querySelector('input[name="price"]') ||
            document.querySelector('input[id*="price"]') ||
            document.querySelector('input[data-qa*="price"]');
        if (priceInput) {
            priceInput.scrollIntoView({ block: "center" });
            await wait(250);
            const priceVal = data && data.price != null ? String(data.price) : "20";
            await typeTextSlow(priceInput, priceVal);
            console.log("[EtsyFlow] [OLD UI] Price filled", priceVal);
            await wait(250);
        }
        else {
            console.warn("[EtsyFlow] [OLD UI] Price input not found");
        }
        /* 3b) VARİYASYONLAR (varsa) */
        if (data && data.variations) {
            await addVariations(data);
            await wait(500);
        }
        /* 4) QUANTITY */
        const quantityInput = document.querySelector('input[name="quantity"]') ||
            document.querySelector('input[id*="quantity"]') ||
            document.querySelector('input[data-qa*="quantity"]');
        if (quantityInput) {
            quantityInput.scrollIntoView({ block: "center" });
            await wait(250);
            const qtyVal = data && data.quantity != null ? String(data.quantity) : "10";
            await typeTextSlow(quantityInput, qtyVal);
            console.log("[EtsyFlow] [OLD UI] Quantity filled", qtyVal);
            await wait(250);
        }
        else {
            console.warn("[EtsyFlow] [OLD UI] Quantity input not found");
        }
        /* 5) TAGS */
        const tagsInput = document.querySelector('input[name="tags"]') ||
            document.querySelector('input[id*="tag"]') ||
            document.querySelector('input[placeholder*="tag"]') ||
            document.querySelector('input[placeholder*="etiket"]');
        if (tagsInput && data && data.tags) {
            tagsInput.scrollIntoView({ block: "center" });
            await wait(300);
            await typeTextSlow(tagsInput, data.tags);
            console.log("[EtsyFlow] [OLD UI] Tags typed");
            pressEnter(tagsInput);
            console.log("[EtsyFlow] [OLD UI] Tags Enter pressed");
            await wait(400);
        }
        else if (!tagsInput) {
            console.warn("[EtsyFlow] [OLD UI] Tags input not found");
        }
        /* 6) MATERIALS (opsiyonel) */
        const materialsInput = document.querySelector("#listing-materials-input") ||
            document.querySelector('input[placeholder*="Ingredients, components" i]') ||
            document.querySelector('input[aria-describedby="materials-helper"]');
        if (materialsInput && data && data.materials) {
            materialsInput.scrollIntoView({ block: "center" });
            await wait(300);
            await typeTextSlow(materialsInput, data.materials);
            console.log("[EtsyFlow] [OLD UI] Materials filled");
            await wait(300);
        }
        window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        await wait(600);
        console.log("[EtsyFlow] [OLD UI] Sequential fill finished (ready for buttons).");
        /* PROFIL / SHIPPING / PUBLISH */
        await wait(800);
        await clickButtonByTextExact("Add profile", "Add profile");
        await wait(800);
        await clickButtonByTestIdPrefix("apply-readiness-state", "Apply readiness state");
        await wait(1000);
        await clickButtonByTextExact("Select profile", "Select profile");
        await wait(800);
        await clickButtonByTextExact("Apply", "Apply selected profile");
        await wait(1200);
        await fillShippingDimensions();
        await wait(500);
        if (!(await clickButtonBySelector('button[data-testid="publish"]', "First publish click"))) {
            throw new Error("Etsy yayınlama düğmesi bulunamadı.");
        }
        await waitHuman(1200);
        const modal = await waitForSelectorVisible(".wt-overlay__modal.wt-overlay--animation-done", 12000);
        if (!modal) {
            throw new Error("Etsy yayınlama onay penceresi bulunamadı; ilanı Etsy'de kontrol et.");
        }
        else {
            let btn = modal.querySelector('button#shop-manager--listing-publish');
            if (!btn || !isVisible(btn)) {
                const candidates = Array.from(modal.querySelectorAll("button"));
                btn = candidates.find((b) => isVisible(b) && (b.id === "shop-manager--listing-publish" || b.textContent.trim() === "Publish"));
            }
            if (btn) {
                btn.focus();
                await waitHuman(250);
                humanClick(btn);
                await waitHuman(600);
                const stillOpen = document.querySelector(".wt-overlay__modal.wt-overlay--animation-done");
                if (stillOpen) {
                    console.log("[EtsyFlow] [OLD UI] Modal still open, clicking again...");
                    humanClick(btn);
                    await waitHuman(600);
                }
                const stillOpen2 = document.querySelector(".wt-overlay__modal.wt-overlay--animation-done");
                if (stillOpen2) {
                    console.log("[EtsyFlow] [OLD UI] Modal still open, pressing Enter fallback...");
                    btn.focus();
                    btn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
                    btn.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
                    await waitHuman(800);
                }
                if (isVisible(document.querySelector(".wt-overlay__modal.wt-overlay--animation-done"))) {
                    throw new Error("Etsy yayınlama penceresi kapanmadı; formu kontrol et.");
                }
                console.log("[EtsyFlow] [OLD UI] Final Publish attempted.");
            }
            else {
                throw new Error("Etsy yayınlama onayı bulunamadı.");
            }
        }
        console.log("[EtsyFlow] [OLD UI] Profile, shipping and publish sequence completed.");
        window.__etsyFlowFillingForm = false;
        window.__etsyFlowBusy = false;
        try {
            chrome.runtime.sendMessage({ type: "FLOW_DONE", ok: true });
        }
        catch (_) { }
    }
    catch (e) {
        console.error("[EtsyFlow] [OLD UI] fillFinalListingForm error:", e);
        window.__etsyFlowFillingForm = false;
        window.__etsyFlowBusy = false;
        try {
            chrome.runtime.sendMessage({
                type: "FLOW_DONE",
                ok: false,
                error: String(e?.message || e),
            });
        }
        catch (_) { }
    }
}
/* ============================================
   YENİ UI — FORM DOLDURMA
   Selectors: textarea#listing-title-input,
              input#listing-price-input,
              input#listing-quantity-input,
              input#listing-tags-input,
              button#listing-tags-button,
              input#category-field-search,
              select#when-made-select,
              input[name="whoMade"],
              input[name="isSupply"],
              button#shop-manager--listing-publish
============================================ */
async function fillNewUIListingForm(data) {
    if (window.__etsyFlowFillingForm === true) {
        console.log("[EtsyFlow] fillNewUIListingForm skipped: already filling form.");
        return;
    }
    window.__etsyFlowFillingForm = true;
    console.log("[EtsyFlow] [NEW UI] Filling listing form:", data || {});
    try {
        /* 1) TITLE */
        const titleInput = await waitForSelectorVisible('textarea#listing-title-input', 8000);
        if (titleInput) {
            titleInput.scrollIntoView({ block: "center" });
            await wait(300);
            await typeTextSlow(titleInput, (data && data.title) || "");
            console.log("[EtsyFlow] [NEW UI] Title filled");
            await wait(400);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Title input not found");
        }
        await waitHuman(800);
        /* 2) IMAGES (Base64 öncelik, URL fallback) */
        const base64Images = [data?.image_1_base64, data?.image_2_base64, data?.image_3_base64].filter(Boolean);
        if (base64Images.length) {
            if (data && data.__imagesUploaded) {
                console.log("[EtsyFlow] [NEW UI] Images already uploaded, skipping.");
            }
            else {
                console.log("[EtsyFlow] [NEW UI] Uploading Base64 images");
                const ok = await uploadBase64Images(data);
                if (!ok)
                    throw new Error("Ürün görselleri Etsy'ye eklenemedi.");
                try {
                    if (data)
                        data.__imagesUploaded = true;
                    if (lastListingData)
                        lastListingData.__imagesUploaded = true;
                }
                catch (_) { }
                await waitHuman(ok ? 4500 : 1500);
            }
        }
        else {
            const imageUrls = listingImageUrls(data);
            if (imageUrls.length) {
                console.log("[EtsyFlow] [NEW UI] Uploading images via URL:", imageUrls);
                const ok = await uploadImages(imageUrls);
                if (!ok)
                    throw new Error("Ürün görselleri indirilemedi veya Etsy'ye eklenemedi.");
                await waitHuman(4500);
            }
            else {
                throw new Error("Üründe görsel yok.");
            }
        }
        /* 3) DESCRIPTION */
        const descInput = document.querySelector('textarea#listing-description-textarea');
        if (descInput) {
            descInput.scrollIntoView({ block: "center" });
            await wait(300);
            await typeTextSlow(descInput, (data && data.description) || "");
            console.log("[EtsyFlow] [NEW UI] Description filled");
            await wait(400);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Description textarea not found");
        }
        /* 4) TAGS — input#listing-tags-input + button#listing-tags-button */
        const tagInput = document.querySelector('input#listing-tags-input');
        const tagBtn = document.querySelector('button#listing-tags-button');
        if (tagInput && tagBtn && data && data.tags) {
            const rawTags = String(data.tags);
            const tagList = rawTags.split(",").map(t => t.trim()).filter(Boolean);
            console.log("[EtsyFlow] [NEW UI] Adding tags:", tagList);
            for (const tag of tagList) {
                fillInput(tagInput, "");
                await wait(150);
                fillInput(tagInput, tag);
                await wait(200);
                strongClick(tagBtn);
                await wait(350);
            }
            console.log("[EtsyFlow] [NEW UI] Tags added.");
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Tags input or button not found, or no tags in data.");
        }
        /* 5) PRICE — input#listing-price-input */
        const priceInput = document.querySelector('input#listing-price-input');
        if (priceInput) {
            priceInput.scrollIntoView({ block: "center" });
            await wait(300);
            const priceVal = data && data.price != null ? String(data.price) : "20";
            await typeTextSlow(priceInput, priceVal);
            console.log("[EtsyFlow] [NEW UI] Price filled:", priceVal);
            await wait(300);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Price input not found");
        }
        /* 6) QUANTITY — input#listing-quantity-input */
        const qtyInput = document.querySelector('input#listing-quantity-input');
        if (qtyInput) {
            qtyInput.scrollIntoView({ block: "center" });
            await wait(300);
            const qtyVal = data && data.quantity != null ? String(data.quantity) : "10";
            await typeTextSlow(qtyInput, qtyVal);
            console.log("[EtsyFlow] [NEW UI] Quantity filled:", qtyVal);
            await wait(300);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Quantity input not found");
        }
        /* 7) CATEGORY — input#category-field-search → seçenek tıkla */
        const catSearchInput = document.querySelector('input#category-field-search');
        if (catSearchInput) {
            catSearchInput.scrollIntoView({ block: "center" });
            const categoryName = (data && (data.category || data.category_name)) || "wall decor";
            console.log("[EtsyFlow] [NEW UI] Typing category:", categoryName);
            fillInput(catSearchInput, "");
            await wait(300);
            fillInput(catSearchInput, categoryName);
            await wait(1200);
            // Önce dropdown li[role="option"] dene
            const liOption = document.querySelector('li[role="option"], li[data-category-typeahead-list="true"][role="option"]');
            if (liOption) {
                console.log("[EtsyFlow] [NEW UI] Clicking category dropdown option:", liOption.textContent.trim());
                strongClick(liOption);
                await wait(1000);
            }
            else {
                // Fallback: sayfa üzerindeki category radio butonlarına bak
                const catRadio = document.querySelector('input[id^="category-"]');
                if (catRadio && isReallyVisible(catRadio)) {
                    const label = catRadio.closest('label') || catRadio;
                    strongClick(label);
                    strongClick(catRadio);
                    catRadio.checked = true;
                    ["input", "change", "click"].forEach(ev => catRadio.dispatchEvent(new Event(ev, { bubbles: true })));
                    console.log("[EtsyFlow] [NEW UI] Category radio clicked (fallback):", catRadio.id);
                    await wait(1000);
                }
                else {
                    console.warn("[EtsyFlow] [NEW UI] No category option found after typing.");
                }
            }
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Category search input not found");
        }
        /* 7b) VARİYASYONLAR (varsa) */
        if (data && data.variations) {
            await addVariations(data);
            await wait(500);
        }
        /* 8) WHEN MADE — select#when-made-select → "made_to_order" */
        const whenMadeSelect = document.querySelector('select#when-made-select');
        if (whenMadeSelect) {
            whenMadeSelect.scrollIntoView({ block: "center" });
            whenMadeSelect.value = "made_to_order";
            ["input", "change", "click"].forEach(ev => whenMadeSelect.dispatchEvent(new Event(ev, { bubbles: true })));
            console.log("[EtsyFlow] [NEW UI] Made To Order selected");
            await wait(500);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] when-made-select not found");
        }
        /* 9) WHO MADE IT — input[name="whoMade"] → ilk radio = "I did" */
        window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        await waitHuman(800);
        const whoMadeRadios = Array.from(document.querySelectorAll('input[name="whoMade"]')).filter(el => isReallyVisible(el));
        if (whoMadeRadios.length) {
            const whoMade = whoMadeRadios[0];
            const card = whoMade.closest('label') || whoMade;
            card.scrollIntoView({ block: "center" });
            strongClick(card);
            strongClick(whoMade);
            whoMade.checked = true;
            ["input", "change", "click"].forEach(ev => whoMade.dispatchEvent(new Event(ev, { bubbles: true })));
            console.log("[EtsyFlow] [NEW UI] whoMade = I did (first radio)");
            await wait(500);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] whoMade radios not found");
        }
        /* 10) WHAT IS IT — input[name="isSupply"] → ilk radio = "A finished product" */
        const isSupplyRadios = Array.from(document.querySelectorAll('input[name="isSupply"]')).filter(el => isReallyVisible(el));
        if (isSupplyRadios.length) {
            const isSupply = isSupplyRadios[0];
            const card = isSupply.closest('label') || isSupply;
            card.scrollIntoView({ block: "center" });
            strongClick(card);
            strongClick(isSupply);
            isSupply.checked = true;
            ["input", "change", "click"].forEach(ev => isSupply.dispatchEvent(new Event(ev, { bubbles: true })));
            console.log("[EtsyFlow] [NEW UI] isSupply = A finished product (first radio)");
            await wait(500);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] isSupply radios not found");
        }
        /* 11a) PROCESSING PROFİL — Add profile → Apply (apply-readiness-state) */
        await wait(800);
        const addProfileClicked = await clickButtonByTextExact("Add profile", "Add profile (NEW UI)");
        if (addProfileClicked) {
            await wait(1000);
            await clickButtonByTestIdPrefix("apply-readiness-state", "Apply readiness state (NEW UI)");
            await wait(1200);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Add profile button not found, skipping processing profile step.");
        }
        /* 11b) SHİPPİNG PROFİL */
        await wait(800);
        const profileClicked = await clickButtonByTextExact("Select profile", "Select profile (NEW UI)");
        if (profileClicked) {
            await wait(1000);
            await clickButtonByTextExact("Apply", "Apply shipping profile (NEW UI)");
            await wait(1200);
        }
        else {
            console.warn("[EtsyFlow] [NEW UI] Select profile button not found, trying wt-btn--secondary.wt-no-wrap");
            const fallbackProfileBtn = document.querySelector('button.wt-btn.wt-btn--secondary.wt-no-wrap');
            if (fallbackProfileBtn && isReallyVisible(fallbackProfileBtn)) {
                fallbackProfileBtn.scrollIntoView({ block: "center" });
                strongClick(fallbackProfileBtn);
                await wait(1000);
                await clickButtonByTextExact("Apply", "Apply shipping profile fallback (NEW UI)");
                await wait(1200);
            }
        }
        await fillShippingDimensions();
        await wait(500);
        /* 12) PUBLISH */
        window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        await waitHuman(800);
        // İlk publish butonu: data-testid="publish"
        const publishBtn = await waitForSelectorVisible('button[data-testid="publish"]', 8000);
        if (publishBtn) {
            publishBtn.scrollIntoView({ block: "center" });
            await waitHuman(500);
            humanClick(publishBtn);
            console.log("[EtsyFlow] [NEW UI] First publish clicked");
            await waitHuman(2000);
            // İkinci publish butonu: id="shop-manager--listing-publish"
            const confirmPublishBtn = await waitForSelectorVisible('button#shop-manager--listing-publish', 8000);
            if (confirmPublishBtn) {
                confirmPublishBtn.scrollIntoView({ block: "center" });
                await waitHuman(300);
                humanClick(confirmPublishBtn);
                console.log("[EtsyFlow] [NEW UI] Confirm publish clicked");
                await waitHuman(2000);
                if (isVisible(document.querySelector('button#shop-manager--listing-publish'))) {
                    throw new Error("Etsy yayınlama onayı açık kaldı; formu kontrol et.");
                }
            }
            else {
                throw new Error("Etsy yayınlama onayı bulunamadı; ilanı Etsy'de kontrol et.");
            }
        }
        else {
            throw new Error("Etsy yayınlama düğmesi bulunamadı.");
        }
        console.log("[EtsyFlow] [NEW UI] Form fill sequence completed.");
        // Temizlik
        window.__etsyFlowFillingForm = false;
        window.__etsyFlowBusy = false;
        try {
            chrome.runtime.sendMessage({ type: "FLOW_DONE", ok: true });
        }
        catch (_) { }
    }
    catch (e) {
        console.error("[EtsyFlow] [NEW UI] fillNewUIListingForm error:", e);
        window.__etsyFlowFillingForm = false;
        window.__etsyFlowBusy = false;
        try {
            chrome.runtime.sendMessage({
                type: "FLOW_DONE",
                ok: false,
                error: String(e?.message || e),
            });
        }
        catch (_) { }
    }
}
/* ============================================
   3. UI — FORM DOLDURMA
   Eski UI baz alınır; category, when-made, whoMade, isSupply inline doldurlur
============================================ */
async function fillThirdUIListingForm(data) {
    if (window.__etsyFlowFillingForm === true) {
        console.log("[EtsyFlow] fillThirdUIListingForm skipped: already filling form.");
        return;
    }
    window.__etsyFlowFillingForm = true;
    console.log("[EtsyFlow] [THIRD UI] Filling listing form:", data || {});
    try {
        /* 1) TITLE */
        let titleInput = document.querySelector('input[name="title"]') ||
            document.querySelector('textarea[name="title"]') ||
            document.querySelector('input[id*="title"]') ||
            document.querySelector('textarea[id*="title"]') ||
            document.querySelector('input[placeholder*="title" i]') ||
            document.querySelector('textarea[placeholder*="title" i]') ||
            document.querySelector('input[aria-label*="title" i]') ||
            document.querySelector('textarea[aria-label*="title" i]');
        if (!titleInput)
            titleInput = document.querySelector('input[type="text"], textarea');
        if (titleInput) {
            titleInput.scrollIntoView({ block: "center" });
            await wait(250);
            await typeTextSlow(titleInput, (data && data.title) || "");
            console.log("[EtsyFlow] [THIRD UI] Title filled");
            await wait(300);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] Title input not found");
        }
        await waitHuman(1200);
        /* 2) IMAGES (Base64 öncelik, URL fallback) */
        const base64Images = [data?.image_1_base64, data?.image_2_base64, data?.image_3_base64].filter(Boolean);
        if (base64Images.length) {
            if (data && data.__imagesUploaded) {
                console.log("[EtsyFlow] [THIRD UI] Images already uploaded, skipping.");
            }
            else {
                console.log("[EtsyFlow] [THIRD UI] Uploading Base64 images");
                const ok = await uploadBase64Images(data);
                if (!ok)
                    throw new Error("Ürün görselleri Etsy'ye eklenemedi.");
                try {
                    if (data)
                        data.__imagesUploaded = true;
                    if (lastListingData)
                        lastListingData.__imagesUploaded = true;
                }
                catch (_) { }
                await waitHuman(ok ? 4500 : 1500);
            }
        }
        else {
            const imageUrls = listingImageUrls(data);
            if (imageUrls.length) {
                console.log("[EtsyFlow] [THIRD UI] Uploading images via URL:", imageUrls);
                const ok = await uploadImages(imageUrls);
                if (!ok)
                    throw new Error("Ürün görselleri indirilemedi veya Etsy'ye eklenemedi.");
                await waitHuman(4500);
            }
            else {
                throw new Error("Üründe görsel yok.");
            }
        }
        /* 3) DESCRIPTION */
        const descTextarea = document.querySelector('textarea[name="description"]') ||
            document.querySelector('textarea[id*="description"]') ||
            document.querySelector('textarea[data-qa*="description"]');
        if (descTextarea) {
            descTextarea.scrollIntoView({ block: "center" });
            await wait(250);
            await typeTextSlow(descTextarea, (data && data.description) || "");
            console.log("[EtsyFlow] [THIRD UI] Description filled");
            await wait(300);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] Description textarea not found");
        }
        /* 4) PRICE */
        const priceInput = document.querySelector('input[data-testid="price-input"]') ||
            document.querySelector('input[id*="price"]') ||
            document.querySelector('input[name="price"]') ||
            document.querySelector('input[data-qa*="price"]');
        if (priceInput) {
            priceInput.scrollIntoView({ block: "center" });
            await wait(250);
            const priceVal = data && data.price != null ? String(data.price) : "20";
            await typeTextSlow(priceInput, priceVal);
            console.log("[EtsyFlow] [THIRD UI] Price filled", priceVal);
            await wait(250);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] Price input not found");
        }
        /* 4b) VARİYASYONLAR (varsa) */
        if (data && data.variations) {
            await addVariations(data);
            await wait(500);
        }
        /* 5) QUANTITY */
        const quantityInput = document.querySelector('input[name="quantity"]') ||
            document.querySelector('input[id*="quantity"]') ||
            document.querySelector('input[data-qa*="quantity"]');
        if (quantityInput) {
            quantityInput.scrollIntoView({ block: "center" });
            await wait(250);
            const qtyVal = data && data.quantity != null ? String(data.quantity) : "10";
            await typeTextSlow(quantityInput, qtyVal);
            console.log("[EtsyFlow] [THIRD UI] Quantity filled", qtyVal);
            await wait(250);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] Quantity input not found");
        }
        /* 6) TAGS */
        const tagsInput = document.querySelector('input[name="tags"]') ||
            document.querySelector('input[id*="tag"]') ||
            document.querySelector('input[placeholder*="tag"]') ||
            document.querySelector('input[placeholder*="etiket"]');
        if (tagsInput && data && data.tags) {
            tagsInput.scrollIntoView({ block: "center" });
            await wait(300);
            await typeTextSlow(tagsInput, data.tags);
            console.log("[EtsyFlow] [THIRD UI] Tags typed");
            pressEnter(tagsInput);
            console.log("[EtsyFlow] [THIRD UI] Tags Enter pressed");
            await wait(400);
        }
        else if (!tagsInput) {
            console.warn("[EtsyFlow] [THIRD UI] Tags input not found");
        }
        /* 7) MATERIALS (opsiyonel) */
        const materialsInput = document.querySelector("#listing-materials-input") ||
            document.querySelector('input[placeholder*="Ingredients, components" i]') ||
            document.querySelector('input[aria-describedby="materials-helper"]');
        if (materialsInput && data && data.materials) {
            materialsInput.scrollIntoView({ block: "center" });
            await wait(300);
            await typeTextSlow(materialsInput, data.materials);
            console.log("[EtsyFlow] [THIRD UI] Materials filled");
            await wait(300);
        }
        /* 8) CATEGORY — 3. arayüzün yeni category input'u */
        const catSearchInput = document.querySelector('input#listing-editor_category-search-typeahead');
        if (catSearchInput) {
            catSearchInput.scrollIntoView({ block: "center" });
            const categoryName = (data && (data.category || data.category_name)) || "wall decor";
            console.log("[EtsyFlow] [THIRD UI] Typing category:", categoryName);
            fillInput(catSearchInput, "");
            await wait(300);
            fillInput(catSearchInput, categoryName);
            await wait(1200);
            const liOption = document.querySelector('li[role="option"]');
            if (liOption) {
                console.log("[EtsyFlow] [THIRD UI] Clicking category option:", liOption.textContent.trim());
                strongClick(liOption);
                await wait(1000);
            }
            else {
                console.warn("[EtsyFlow] [THIRD UI] No category option found after typing.");
            }
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] Category search input not found");
        }
        /* 8b) ITEM TYPE — bazı kategorilerde category sonrası "What type of item is it?" çıkıyor */
        await wait(3000);
        const itemTypeBtn = document.querySelector('button#category-mixed-listing-type');
        if (itemTypeBtn && isReallyVisible(itemTypeBtn)) {
            itemTypeBtn.scrollIntoView({ block: "center" });
            strongClick(itemTypeBtn);
            await wait(800);
            const firstTypeOption = Array.from(document.querySelectorAll('li[role="option"]'))
                .find(li => isReallyVisible(li));
            if (firstTypeOption) {
                console.log("[EtsyFlow] [THIRD UI] Item type selected:", firstTypeOption.textContent.trim());
                strongClick(firstTypeOption);
                await wait(1200);
            }
            else {
                console.warn("[EtsyFlow] [THIRD UI] Item type option not found in dropdown.");
            }
        }
        else {
            console.log("[EtsyFlow] [THIRD UI] No item type dropdown for this category, skipping.");
        }
        /* 9) WHEN MADE — category (ve varsa item type) seçiminden sonra lazy yükleniyor, bekle */
        const whenMadeSelect = await waitForSelectorVisible('select#when-made-select', 8000);
        if (whenMadeSelect) {
            whenMadeSelect.scrollIntoView({ block: "center" });
            whenMadeSelect.value = "made_to_order";
            ["input", "change", "click"].forEach(ev => whenMadeSelect.dispatchEvent(new Event(ev, { bubbles: true })));
            console.log("[EtsyFlow] [THIRD UI] Made To Order selected");
            await wait(500);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] when-made-select not found after category selection");
        }
        /* 10) WHO MADE IT — inline, ilk görünür radio */
        const whoMadeRadios = Array.from(document.querySelectorAll('input[name="whoMade"]')).filter(el => isReallyVisible(el));
        if (whoMadeRadios.length) {
            const whoMade = whoMadeRadios[0];
            const card = whoMade.closest('[data-clg-id="WtCheckable"]') || whoMade.closest('label') || whoMade;
            card.scrollIntoView({ block: "center" });
            strongClick(card);
            strongClick(whoMade);
            whoMade.checked = true;
            ["input", "change", "click"].forEach(ev => whoMade.dispatchEvent(new Event(ev, { bubbles: true })));
            console.log("[EtsyFlow] [THIRD UI] whoMade = I did (first radio)");
            await wait(500);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] whoMade radios not found");
        }
        /* 11) WHAT IS IT — inline, ilk görünür radio */
        const isSupplyRadios = Array.from(document.querySelectorAll('input[name="isSupply"]')).filter(el => isReallyVisible(el));
        if (isSupplyRadios.length) {
            const isSupply = isSupplyRadios[0];
            const card = isSupply.closest('[data-clg-id="WtCheckable"]') || isSupply.closest('label') || isSupply;
            card.scrollIntoView({ block: "center" });
            strongClick(card);
            strongClick(isSupply);
            isSupply.checked = true;
            ["input", "change", "click"].forEach(ev => isSupply.dispatchEvent(new Event(ev, { bubbles: true })));
            console.log("[EtsyFlow] [THIRD UI] isSupply = A finished product (first radio)");
            await wait(500);
        }
        else {
            console.warn("[EtsyFlow] [THIRD UI] isSupply radios not found");
        }
        window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        await wait(600);
        console.log("[EtsyFlow] [THIRD UI] Sequential fill finished (ready for buttons).");
        /* 12) PROCESSING PROFILE */
        await wait(800);
        await clickButtonByTextExact("Add profile", "Add profile (THIRD UI)");
        await wait(800);
        await clickButtonByTestIdPrefix("apply-readiness-state", "Apply readiness state (THIRD UI)");
        /* 13) SHIPPING PROFILE */
        await wait(1000);
        await clickButtonByTextExact("Select profile", "Select profile (THIRD UI)");
        await wait(800);
        await clickButtonByTextExact("Apply", "Apply shipping profile (THIRD UI)");
        await wait(1200);
        await fillShippingDimensions();
        await wait(500);
        /* 14) PUBLISH */
        if (!(await clickButtonBySelector('button[data-testid="publish"]', "First publish click (THIRD UI)"))) {
            throw new Error("Etsy yayınlama düğmesi bulunamadı.");
        }
        await waitHuman(1200);
        const modal = await waitForSelectorVisible(".wt-overlay__modal.wt-overlay--animation-done", 12000);
        if (!modal) {
            throw new Error("Etsy yayınlama onay penceresi bulunamadı; ilanı Etsy'de kontrol et.");
        }
        else {
            let btn = modal.querySelector('button#shop-manager--listing-publish');
            if (!btn || !isVisible(btn)) {
                const candidates = Array.from(modal.querySelectorAll("button"));
                btn = candidates.find((b) => isVisible(b) && (b.id === "shop-manager--listing-publish" || b.textContent.trim() === "Publish"));
            }
            if (btn) {
                btn.focus();
                await waitHuman(250);
                humanClick(btn);
                await waitHuman(600);
                const stillOpen = document.querySelector(".wt-overlay__modal.wt-overlay--animation-done");
                if (stillOpen) {
                    console.log("[EtsyFlow] [THIRD UI] Modal still open, clicking again...");
                    humanClick(btn);
                    await waitHuman(600);
                }
                if (isVisible(document.querySelector(".wt-overlay__modal.wt-overlay--animation-done"))) {
                    throw new Error("Etsy yayınlama penceresi kapanmadı; formu kontrol et.");
                }
                console.log("[EtsyFlow] [THIRD UI] Final Publish attempted.");
            }
            else {
                throw new Error("Etsy yayınlama onayı bulunamadı.");
            }
        }
        console.log("[EtsyFlow] [THIRD UI] Form fill sequence completed.");
        window.__etsyFlowFillingForm = false;
        window.__etsyFlowBusy = false;
        try {
            chrome.runtime.sendMessage({ type: "FLOW_DONE", ok: true });
        }
        catch (_) { }
    }
    catch (e) {
        console.error("[EtsyFlow] [THIRD UI] fillThirdUIListingForm error:", e);
        window.__etsyFlowFillingForm = false;
        window.__etsyFlowBusy = false;
        try {
            chrome.runtime.sendMessage({
                type: "FLOW_DONE",
                ok: false,
                error: String(e?.message || e),
            });
        }
        catch (_) { }
    }
}
/* ============================================
   UI TESPİT FONKSİYONU
   YENİ UI: select#when-made-select + input[name="whoMade"] ana formda görünür
   ESKİ UI: bunlar modal wizard içinde olur
   3. UI: input#listing-editor_category-search-typeahead ana formda görünür
============================================ */
function detectUIVersion() {
    // 3. arayüz: kategori alanı farklı ID ile geliyor
    const thirdUICategoryInput = document.querySelector('input#listing-editor_category-search-typeahead');
    if (thirdUICategoryInput) {
        return "third";
    }
    // Yeni arayüz: when-made select + whoMade ana formda görünür
    const whenMadeInForm = document.querySelector('select#when-made-select');
    const whoMadeInForm = document.querySelector('input[name="whoMade"]');
    if (whenMadeInForm && whoMadeInForm) {
        return "new";
    }
    return "old";
}
/* ============================================
   ANA FLOW MOTORU
============================================ */
function runAutomationStep(listingData) {
    if (window.__etsyFlowRunning === true) {
        console.log("[EtsyFlow] runAutomationStep skipped: already running.");
        return;
    }
    window.__etsyFlowRunning = true;
    try {
        if (!listingData && lastListingData)
            listingData = lastListingData;
        if (listingData)
            lastListingData = listingData;
        console.log("[EtsyFlow] Running automation step on", window.location.href);
        const path = window.location.pathname;
        console.log("[EtsyFlow] path:", path);
        // ============================================================
        // ESKİ UI: Modal dialog var mı? (kategori wizard veya detay wizard)
        // ============================================================
        const modalDialog = document.querySelector('div.wt-dialog[role="dialog"][aria-modal="true"]');
        if (modalDialog) {
            const categoryInput = modalDialog.querySelector('#field-category input#category-field-search, ' +
                '#field-category input[data-clg-id="WtInput"], ' +
                "input#category-field-search");
            if (categoryInput && categoryInput.offsetParent !== null) {
                console.log("[EtsyFlow] [OLD UI] On category search popup (dialog).");
                const categoryName = (listingData && (listingData.category || listingData.category_name)) || "wall decor";
                console.log("[EtsyFlow] [OLD UI] Using category:", categoryName);
                fillInput(categoryInput, "");
                fillInput(categoryInput, categoryName);
                setTimeout(() => {
                    const firstOption = modalDialog.querySelector('li[data-category-typeahead-list="true"][role="option"]');
                    if (firstOption) {
                        console.log("[EtsyFlow] [OLD UI] Clicking first category option:", firstOption.textContent.trim());
                        strongClick(firstOption);
                    }
                    else {
                        console.warn("[EtsyFlow] [OLD UI] No category option found in dialog.");
                    }
                    setTimeout(() => {
                        const primaryButton = modalDialog.querySelector("button.wt-btn.wt-btn--primary") ||
                            document.querySelector('div[role="dialog"] button.wt-btn.wt-btn--primary');
                        if (primaryButton) {
                            console.log("[EtsyFlow] [OLD UI] Clicking category popup primary button.");
                            strongClick(primaryButton);
                            setTimeout(() => {
                                console.log("[EtsyFlow] [OLD UI] Re-running step after category popup.");
                                window.__etsyFlowRunning = false;
                                runAutomationStep();
                            }, 1500);
                        }
                        else {
                            console.warn("[EtsyFlow] [OLD UI] Primary button not found on category popup.");
                            window.__etsyFlowRunning = false;
                        }
                    }, 500);
                }, 500);
                return;
            }
            const whenMadeSelect = modalDialog.querySelector("#when-made-select, select#when-made-select");
            const visibleWhoMade = Array.from(modalDialog.querySelectorAll('input[name="whoMade"]')).filter((el) => el.offsetParent !== null);
            const visibleIsSupply = Array.from(modalDialog.querySelectorAll('input[name="isSupply"]')).filter((el) => el.offsetParent !== null);
            const visibleHowMade = Array.from(modalDialog.querySelectorAll('input[name="howMade"]')).filter((el) => el.offsetParent !== null);
            const visibleTools = Array.from(modalDialog.querySelectorAll('input[name="whatTools"]')).filter((el) => el.offsetParent !== null);
            const hasWizardStuff = whenMadeSelect || visibleWhoMade.length || visibleIsSupply.length || visibleHowMade.length || visibleTools.length;
            if (hasWizardStuff) {
                console.log("[EtsyFlow] [OLD UI] On when-made / details wizard (dialog).");
                const clickedWho = clickRadioByLabelText(modalDialog, "whoMade", "I did", "Who made it");
                if (!clickedWho)
                    clickFirstVisibleRadio(modalDialog, "whoMade", "Who made it");
                const clickedWhat = clickRadioByLabelText(modalDialog, "isSupply", "A finished product", "What is it");
                if (!clickedWhat)
                    clickFirstVisibleRadio(modalDialog, "isSupply", "What is it");
                if (whenMadeSelect && whenMadeSelect.options.length > 1) {
                    whenMadeSelect.value = whenMadeSelect.options[1].value;
                    ["input", "change", "click"].forEach((ev) => whenMadeSelect.dispatchEvent(new Event(ev, { bubbles: true })));
                    console.log("[EtsyFlow] [OLD UI] when-made second option selected. value=", whenMadeSelect.value);
                }
                if (visibleHowMade.length > 0)
                    clickFirstVisibleRadio(modalDialog, "howMade", "How made");
                if (visibleTools.length > 0) {
                    const tools = visibleTools[0];
                    if (!tools.checked) {
                        const toolsContainer = tools.closest('div[data-clg-id="WtCheckable"]') || tools.closest("label") || tools;
                        strongClick(toolsContainer || tools);
                        tools.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                }
                setTimeout(() => {
                    const continueButton = modalDialog.querySelector("button.wt-btn.wt-btn--primary") ||
                        document.querySelector('div[role="dialog"] button.wt-btn.wt-btn--primary');
                    if (continueButton) {
                        console.log("[EtsyFlow] [OLD UI] Clicking wizard continue button.");
                        strongClick(continueButton);
                        setTimeout(() => {
                            const stillDialog = document.querySelector('div.wt-dialog[role="dialog"][aria-modal="true"]');
                            if (!stillDialog) {
                                console.log("[EtsyFlow] [OLD UI] Wizard dialog closed, moving on to final form.");
                                window.__etsyFlowRunning = false;
                                runAutomationStep();
                            }
                            else {
                                console.log("[EtsyFlow] [OLD UI] Wizard dialog still open (probably validation).");
                                window.__etsyFlowRunning = false;
                            }
                        }, 1500);
                    }
                    else {
                        console.warn("[EtsyFlow] [OLD UI] Continue button not found in wizard.");
                        window.__etsyFlowRunning = false;
                    }
                }, 500);
                return;
            }
        }
        // ============================================================
        // FORM SAYFASI — Eski mi Yeni mi? UI tespiti burada yapılır
        // ============================================================
        const finalTitleInput = document.querySelector('input[name="title"]') ||
            document.querySelector('textarea[name="title"]') ||
            document.querySelector('input[id*="title"]') ||
            document.querySelector('textarea[id*="title"]');
        if (finalTitleInput && isReallyVisible(finalTitleInput)) {
            const uiVersion = detectUIVersion();
            console.log("[EtsyFlow] UI version detected:", uiVersion);
            window.__etsyFlowRunning = false;
            if (uiVersion === "third") {
                console.log("[EtsyFlow] → Routing to THIRD UI flow.");
                fillThirdUIListingForm(listingData);
            }
            else if (uiVersion === "new") {
                console.log("[EtsyFlow] → Routing to NEW UI flow.");
                fillNewUIListingForm(listingData);
            }
            else {
                console.log("[EtsyFlow] → Routing to OLD UI flow.");
                fillFinalListingForm(listingData);
            }
            return;
        }
        // ============================================================
        // tools/listings sayfası — doğrudan listing editor'a git
        // ============================================================
        if (path.startsWith("/your/shops/me/tools/listings")) {
            console.log('[EtsyFlow] On tools/listings page, opening listing editor directly...');
            window.__etsyFlowRunning = false;
            window.location.href = 'https://www.etsy.com/your/shops/me/listing-editor/create';
            return;
        }
        if (path.startsWith("/your/shops/me/listing-editor/create")) {
            try {
                sessionStorage.removeItem("etsyFlowDetour");
            }
            catch { }
            console.log("[EtsyFlow] On listing-editor/create but no known sub-step matched yet, retrying...");
            setTimeout(() => {
                window.__etsyFlowRunning = false;
                runAutomationStep();
            }, 1000);
            return;
        }
        if (path.startsWith("/your/shops/me/")) {
            try {
                const stored = sessionStorage.getItem("etsyFlowDetour");
                const detour = stored ? JSON.parse(stored) : null;
                const recentCount = detour && Date.now() - detour.at < 10 * 60 * 1000 ? Number(detour.count) || 0 : 0;
                if (recentCount < 3) {
                    sessionStorage.setItem("etsyFlowDetour", JSON.stringify({ count: recentCount + 1, at: Date.now() }));
                    console.log(`[EtsyFlow] Etsy ara sayfası atlanıyor: ${path}`);
                    window.__etsyFlowRunning = false;
                    window.location.href = "https://www.etsy.com/your/shops/me/listing-editor/create";
                    return;
                }
                console.warn(`[EtsyFlow] Etsy ara sayfası yönlendirme sınırına ulaştı: ${path}`);
            }
            catch (e) {
                console.warn("[EtsyFlow] Etsy ara sayfası yönlendirme durumu okunamadı:", e);
            }
        }
        console.log("[EtsyFlow] No known step matched on this page.");
        window.__etsyFlowRunning = false;
    }
    catch (e) {
        console.error("[EtsyFlow] runAutomationStep error:", e);
        window.__etsyFlowRunning = false;
    }
}
/* ============================================
   BACKGROUND MESAJLARI
============================================ */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // health-check
    if (message.type === "PING") {
        sendResponse({ ok: true, pong: true });
        return true;
    }
    if (message.type === "FILL_LISTING") {
        const data = message.data || {};
        lastListingData = data;
        console.log("[EtsyFlow] Filling listing with data (direct):", data);
        fillFinalListingForm(data);
        sendResponse({ filled: true });
        return true;
    }
    if (message.type === "START_FULL_FLOW") {
        if (window.__etsyFlowBusy === true) {
            console.log("[EtsyFlow] START_FULL_FLOW skipped: already busy.");
            sendResponse({ started: false, reason: "already_busy" });
            return true;
        }
        window.__etsyFlowBusy = true;
        console.log("[EtsyFlow] START_FULL_FLOW triggered, lock acquired.");
        // 1. Önce mesajla gelen data'yı kullan
        if (message.data) {
            lastListingData = message.data;
            console.log("[EtsyFlow] Using listing data from message.");
            runAutomationStep(lastListingData);
            sendResponse({ started: true, source: "message" });
            return true;
        }
        // 2. Fallback: storage
        chrome.storage.local.get(["etsyFlowListingData"], (res) => {
            if (res.etsyFlowListingData) {
                lastListingData = res.etsyFlowListingData;
                console.log("[EtsyFlow] Using listing data from storage.");
                runAutomationStep(lastListingData);
            }
            else {
                console.warn("[EtsyFlow] No listing data in message or storage.");
                window.__etsyFlowBusy = false;
            }
        });
        sendResponse({ started: true, source: "storage" });
        return true;
    }
    // default
    sendResponse({ ok: false, error: "Unknown message type" });
    return true;
});
/* ============================================
   AUTO-RUN
============================================ */
chrome.storage.local.get(["etsyFlowListingData", "etsyFlowActive"], (res) => {
    if (res.etsyFlowListingData && res.etsyFlowActive) {
        if (window.__etsyFlowBusy === true) {
            console.log("[EtsyFlow] Auto-run skipped: already busy.");
            return;
        }
        window.__etsyFlowBusy = true;
        console.log("[EtsyFlow] Auto-running step with stored data, lock acquired.");
        lastListingData = res.etsyFlowListingData;
        runAutomationStep(lastListingData);
    }
});
/* ============================================
   İLAN NUMARALARI
   Mağaza ilan listesi açıkken, sayfada görünen ilanların numarası ve başlığı okunur.
   Yükleme akışına karışmaz: akış sürerken ve taslak/pasif listelerde çalışmaz.
============================================ */
function readShopListings(root) {
    const listings = new Map();
    root.querySelectorAll('a[href*="/listing-editor/edit/"]').forEach((a) => {
        const id = (a.getAttribute("href").match(/\/listing-editor\/edit\/(\d{6,20})/) || [])[1];
        const heading = a.closest(".card, li, tr")?.querySelector("h1, h2, h3, h4");
        const title = (heading?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300);
        if (id && title && !listings.has(id))
            listings.set(id, { listingId: id, title });
    });
    return [...listings.values()].slice(0, 100);
}
if (!window.__etsyFlowListingReader) {
    let sentKey = "";
    window.__etsyFlowListingReader = setInterval(async () => {
        try {
            if (!location.pathname.startsWith("/your/shops/me/tools/listings") || /[?&]state=(?!active)/.test(location.search))
                return;
            const listings = readShopListings(document);
            const key = listings.map((l) => l.listingId).join();
            if (!key || key === sentKey)
                return;
            const { etsyFlowActive } = await chrome.storage.local.get("etsyFlowActive");
            if (etsyFlowActive)
                return;
            // Hata olsa da aynı liste tekrar yollanmaz; sayfa her yüklemeden sonra yeniden açılır
            sentKey = key;
            await chrome.runtime.sendMessage({ type: "LISTINGS_SEEN", listings });
        }
        catch (e) {
            // Eklenti yenilendiyse bu sayfadaki eski kopya artık konuşamaz
            if (!chrome.runtime?.id)
                clearInterval(window.__etsyFlowListingReader);
        }
    }, 15000);
}
