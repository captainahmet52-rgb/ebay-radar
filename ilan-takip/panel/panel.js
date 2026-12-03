// İlan Takip paneli — ayarlar, durum ve ilan listesi (IndexedDB'den okunur).
const $ = (id) => document.getElementById(id);
const PAGE = 100;
const STATUS_TEXT = {
  live: "Yayında", oos: "Stok yok", ended: "Kalkmış", removed: "eBay kaldırdı",
  new: "Henüz bakılmadı", error: "Açılamadı", low: "İlgi görmüyor",
};
const HOST = { EBAY_US: "www.ebay.com", EBAY_GB: "www.ebay.co.uk", EBAY_UK: "www.ebay.co.uk", EBAY_DE: "www.ebay.de", EBAY_AU: "www.ebay.com.au", EBAY_CA: "www.ebay.ca" };
let page = 0;
let settings = null;
let currentId = null;

const send = (msg) => chrome.runtime.sendMessage(msg);
const setMsg = (t) => { $("msg").textContent = t || ""; };

function ago(ms) {
  if (!ms) return "—";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "az önce";
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} sa önce` : `${Math.round(h / 24)} gün önce`;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("ilanTakip", 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore("listings", { keyPath: "itemId" });
      store.createIndex("checkedAt", "checkedAt");
      store.createIndex("status", "status");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function isLow(v) {
  const days = (settings && settings.lowDays) || 14;
  return v.status === "live" && v.listedAt && v.listedAt < Date.now() - days * 864e5 && !v.watchers && !v.sold;
}

function matches(v, filter, q) {
  if (filter === "gone" && v.status !== "ended" && v.status !== "removed") return false;
  if (filter === "low" && !isLow(v)) return false;
  if (!["all", "gone", "low"].includes(filter) && v.status !== filter) return false;
  if (!q) return true;
  return [v.title, v.store, v.owner, v.itemId].some((x) => String(x || "").toLowerCase().includes(q));
}

async function loadRows() {
  const filter = $("filter").value;
  const q = $("q").value.trim().toLowerCase();
  const db = await openDb();
  const rows = [];
  let total = 0;
  await new Promise((resolve, reject) => {
    // Sıra: eklentinin gezdiği sırayla (en uzun süredir bakılmayan önce)
    const c = db.transaction("listings").objectStore("listings").index("checkedAt").openCursor();
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return resolve();
      if (matches(cur.value, filter, q)) {
        if (total >= page * PAGE && rows.length < PAGE) rows.push(cur.value);
        total++;
      }
      cur.continue();
    };
    c.onerror = () => reject(c.error);
  });
  db.close();

  const body = $("rows");
  body.textContent = "";
  for (const v of rows) {
    const tr = document.createElement("tr");
    if (v.itemId === currentId) tr.className = "current";
    const st = isLow(v) ? "low" : v.status;
    const link = document.createElement("a");
    link.href = `https://${HOST[v.site] || HOST.EBAY_US}/itm/${v.itemId}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = v.title || v.itemId;
    const cells = [
      link,
      `${v.store || "—"}\n${v.owner || ""}`,
      STATUS_TEXT[st] || st,
      v.watchers == null ? "—" : String(v.watchers),
      v.sold == null ? "—" : String(v.sold),
      v.lastError ? `${ago(v.checkedAt)} · ${v.lastError}` : ago(v.checkedAt),
    ];
    cells.forEach((cell, i) => {
      const td = document.createElement("td");
      if (cell instanceof Node) td.appendChild(cell);
      else td.textContent = cell;
      if (i === 1) td.style.whiteSpace = "pre-line";
      if (i === 2) td.className = `st ${st}`;
      tr.appendChild(td);
    });
    body.appendChild(tr);
  }
  $("count").textContent = `${total} ilan`;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  $("page").textContent = `${page + 1} / ${pages}`;
  $("prev").disabled = page === 0;
  $("next").disabled = page + 1 >= pages;
}

async function loadState() {
  const r = await send({ type: "GET_STATE" });
  if (!r || !r.ok) return;
  const first = !settings;
  settings = r.settings;
  const m = r.meta || {};
  if (first) {
    for (const k of ["token", "apiBase", "tgToken", "tgChat", "perMinute", "lowDays"]) $(k).value = settings[k] ?? "";
    $("enabled").checked = Boolean(settings.enabled);
    if (!settings.token) $("settingsBox").open = true;
  }
  const blocked = m.blockedUntil && m.blockedUntil > Date.now();
  const pill = $("status");
  pill.textContent = !settings.enabled ? "Kapalı" : blocked ? "eBay doğrulaması — bekliyor" : r.busy ? "Bakıyor…" : "Açık";
  pill.className = `pill ${settings.enabled && !blocked ? "on" : "off"}`;
  $("total").textContent = m.total ?? "—";
  $("checkedToday").textContent = m.day === new Date().toISOString().slice(0, 10) ? m.checkedToday || 0 : 0;
  $("goneToday").textContent = m.day === new Date().toISOString().slice(0, 10) ? m.goneToday || 0 : 0;
  currentId = m.current ? m.current.itemId : null;
  $("current").textContent = m.current
    ? m.current.title || m.current.itemId
    : m.lastError ? `Hata: ${m.lastError}` : `Son tur: ${ago(m.lastTickAt)} · Liste: ${ago(m.lastSyncAt)}`;
}

async function run(btn, msg, okText) {
  btn.disabled = true;
  setMsg("…");
  try {
    const r = await send(msg);
    setMsg(r && r.ok ? okText(r) : `Olmadı: ${(r && r.error) || "bilinmeyen hata"}`);
  } finally {
    btn.disabled = false;
    await loadState();
    await loadRows();
  }
}

$("save").onclick = () => run($("save"), {
  type: "SAVE_SETTINGS",
  settings: {
    token: $("token").value.trim(), apiBase: $("apiBase").value.trim() || "https://leanautomation.pro",
    tgToken: $("tgToken").value.trim(), tgChat: $("tgChat").value.trim(),
    perMinute: $("perMinute").value, lowDays: $("lowDays").value, enabled: $("enabled").checked,
  },
}, () => "Kaydedildi");
$("sync").onclick = () => run($("sync"), { type: "SYNC_NOW" }, (r) => `${r.total} ilan listelendi`);
$("tick").onclick = () => run($("tick"), { type: "TICK_NOW" }, (r) => `${r.done} ilana bakıldı`);
$("tg").onclick = () => run($("tg"), { type: "TEST_TELEGRAM" }, () => "Telegram'a deneme mesajı gitti");
$("report").onclick = () => run($("report"), { type: "REPORT_NOW" }, () => "Rapor Telegram'a gönderildi");
$("filter").onchange = () => { page = 0; loadRows(); };
$("q").oninput = () => { page = 0; loadRows(); };
$("prev").onclick = () => { page = Math.max(0, page - 1); loadRows(); };
$("next").onclick = () => { page++; loadRows(); };

loadState().then(loadRows);
setInterval(async () => { await loadState(); await loadRows(); }, 10000);
