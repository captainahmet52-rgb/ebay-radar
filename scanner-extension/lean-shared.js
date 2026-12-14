// =====================================================================
//  ORTAK İÇERİK YARDIMCILARI (content.js ve product.js kullanır)
//  - bekçiye sinyal, kısılmayan bekleme, arka plan köprüsü
//  - Amazon DOĞRULAMA SAYFASI nöbeti (CAPTCHA + "alışverişe devam et" ara sayfası)
//  - sunucu durumu (dinlenme / CAPTCHA) beklemesi, ayar birleştirme
//
//  SERT KURAL: bu dosya doğrulama sayfalarında SADECE OKUR. Hiçbir düğmeye
//  tıklamaz, forma yazmaz, form göndermez, klavye olayı üretmez. Sayfayı bir
//  insan RDP'den geçer; biz yalnızca 15 sn'de bir DOM'a bakıp geçilip
//  geçilmediğini anlarız.
// =====================================================================
(() => {
  try { if (window.__lean && window.__lean.alive()) return; } catch (e) {}
  const L = (window.__lean = {});
  L.alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };

  const MARKET_DOMAIN = { US: "https://www.amazon.com", UK: "https://www.amazon.co.uk" };
  const HOLD_MESSAGE = "Amazon doğrulama istedi — RDP'den bağlanıp kendin geç; geçince eklenti kendisi devam eder";
  const POLL_MS = 15000;          // doğrulama sayfası yoklama aralığı
  const ATTENTION_EVERY = 4;      // her 4 yoklamada (1 dk) bir kez öne getir + bip
  const PAUSE_WAIT_MS = 15000;    // sunucu dinlendirirken bekleme adımı

  // ---------------- temel yardımcılar ----------------
  L.get = (keys) => chrome.storage.local.get(keys);
  L.set = (obj) => chrome.storage.local.set(obj);
  const { get, set } = L;

  // Ekran kapalıyken / pencere gizliyken Chrome sayfadaki setTimeout'ları dakikada bire kadar yavaşlatıyor.
  // Bu yüzden beklemeleri arka plandaki service worker'a yaptırıyoruz; onun zamanlayıcıları kısılmıyor.
  L.sleep = (ms) => {
    ms = Math.max(0, ms || 0);
    if (!ms) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      try {
        chrome.runtime.sendMessage({ type: "SLEEP", ms }, () => { void chrome.runtime.lastError; finish(); });
      } catch (e) { /* eklenti yenilendiyse yedeğe düş */ }
      setTimeout(finish, ms + 50); // yedek: görünür sekmede normal çalışır
    });
  };
  const sleep = L.sleep;

  // Arka plandaki sunucu köprüsüne mesaj
  L.bg = (msg) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(r || { ok: false, error: "Yanıt alınamadı" });
      });
    } catch (e) { resolve({ ok: false, error: e.message }); }
  });
  const bg = L.bg;

  // Bekçiye "sayfa yaşıyor" sinyali (en fazla 5 sn'de bir)
  let lastBeat = 0;
  L.beat = () => {
    const n = Date.now();
    if (n - lastBeat < 5000) return;
    lastBeat = n;
    try { chrome.runtime.sendMessage({ type: "HEARTBEAT" }, () => { void chrome.runtime.lastError; }); } catch (e) {}
  };
  const beat = L.beat;

  function log(msg) {
    try { beat(); } catch (e) {}
    console.log("[Oto Arama • Nöbet] " + msg);
    set({ lastLog: new Date().toLocaleTimeString() + " — " + msg }).catch(() => {});
  }

  // ---------------- ayarlar: sunucu temposu + kullanıcının elle değiştirdikleri ----------------
  // Sunucu tempo ayarı (paceSettings) varsayılanların yerine geçer; kullanıcının popup'ta
  // KENDİ değiştirdiği değerler (userSet) ikisinin de üstündedir.
  L.SETTING_META_KEYS = ["userSet", "paceSettings"];
  L.effective = (raw, keys, defaults) => {
    const userSet = new Set(raw.userSet || []);
    const pace = raw.paceSettings || {};
    const out = {};
    for (const k of keys) {
      if (userSet.has(k) && raw[k] != null && raw[k] !== "") out[k] = Number(raw[k]);
      else if (pace[k] != null) out[k] = Number(pace[k]);
      else out[k] = defaults[k];
    }
    return out;
  };

  // ---------------- site / pazar ----------------
  L.domainFor = (market) => MARKET_DOMAIN[market] || null;
  // Eklentinin sitesi (US → amazon.com, UK → amazon.co.uk) ile bulunulan site farklıysa gidilecek adres
  L.offDomain = async () => {
    const { agentMarket } = await get("agentMarket");
    const base = MARKET_DOMAIN[agentMarket];
    if (!base) return null;
    const want = new URL(base).hostname.replace(/^www\./, "");
    return location.hostname.replace(/^www\./, "") === want ? null : base;
  };

  // ---------------- sunucu durumu: dinlenme / CAPTCHA / kapalı ----------------
  function pauseText(status, until) {
    const t = until ? new Date(until).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "";
    if (status === "resting") return `Sunucu bu eklentiyi dinlendiriyor${t ? " — " + t + "'a kadar" : ""}; süre dolunca kendisi devam eder.`;
    if (status === "captcha") return "Sunucu: Amazon doğrulaması tekrar çıktı, çalışma durduruldu. RDP'den bağlanıp elle geç ya da Kaptan Paneli › Eklentiler'den Devam et de.";
    if (status === "disabled") return "Anahtar geçersiz ya da kapatılmış — Kaptan Paneli › Eklentiler'den kontrol et.";
    return `Sunucu çalışmayı durdurdu (${status}).`;
  }
  let pauseTicks = 0;
  // Sunucu eklentiyi çalıştırmıyorsa bir adım bekler ve mesajı döner; çalışıyorsa null.
  L.pauseStep = async () => {
    const s = await get(["agentStatus", "agentRestUntil", "pauseMsg"]);
    const status = s.agentStatus || "active";
    if (status === "active") {
      pauseTicks = 0;
      if (s.pauseMsg) await set({ pauseMsg: null });
      return null;
    }
    const msg = pauseText(status, s.agentRestUntil);
    if (s.pauseMsg !== msg) await set({ pauseMsg: msg });
    beat();
    await sleep(PAUSE_WAIT_MS);
    pauseTicks++;
    // Süre dolduysa ya da arada bir sunucuya sor: dinlenme bitince nabızla tekrar aktif olur
    const expired = s.agentRestUntil && Date.now() > s.agentRestUntil;
    if (expired || pauseTicks % (status === "disabled" ? 8 : 4) === 0) await bg({ type: "PING_SERVER" });
    return msg;
  };

  // ---------------- Amazon doğrulama sayfası: SADECE OKUMA ----------------
  const CAPTCHA_SEL = 'form[action*="validateCaptcha"], form[action*="/errors/validateCaptcha"], #captchacharacters';
  const NORMAL_SEL = "#nav-belt, #navbar, #nav-logo-sprites, #twotabsearchtextbox, #productTitle, #search, #dp, #ppd";
  // Yeni Amazon sayfası ("Let's confirm you are human" / "I am human", AWS WAF): içinde captcha/awswaf geçen öğe ya da kaynak
  const WAF_ELEMENT_SEL = '#captcha-container, [id*="captcha" i], [class*="captcha" i], [id*="awswaf" i], [class*="awswaf" i]';
  const WAF_SOURCE_SEL = 'iframe[src*="awswaf" i], iframe[src*="captcha" i], script[src*="awswaf" i], script[src*="captcha" i]';
  // SENKRON: src/lib/scanner/captcha-detect.ts (HUMAN_TEXT_RE_SOURCE / CONTINUE_TEXT_RE_SOURCE ve classifyVerification mantığı)
  const HUMAN_RE = /confirm you are (a )?human|verify you are human|i am human|are you a robot|enter the characters you see/i;
  const CONTINUE_RE = /click the button below to continue shopping/i;

  // Saf karar: sayfa özeti → "captcha" | "continue" | null. src/lib/scanner/captcha-detect.ts ile AYNI kural.
  function classifyVerification(s) {
    if (s.oldCaptcha) return "captcha";
    if (s.hasMainContent) return null; // gerçek Amazon içeriği varken yanlış alarm verme
    if (s.captchaElement || s.wafSource || s.wafGlobal) return "captcha";
    const text = s.text || "";
    if (!s.hasSearchBox && text.length < 4000 && HUMAN_RE.test(text)) return "captcha";
    if (text.length < 2000 && CONTINUE_RE.test(text)) return "continue";
    return null;
  }
  L.classifyVerification = classifyVerification;

  // SADECE OKUR (querySelector / textContent). Hiçbir şeye tıklamaz, dokunmaz.
  function snapshotPage() {
    const wafGlobal = (() => { try { return typeof window.AwsWafCaptcha !== "undefined" || typeof window.AwsWafIntegration !== "undefined"; } catch (e) { return false; } })();
    return {
      oldCaptcha: !!document.querySelector(CAPTCHA_SEL),
      hasSearchBox: !!document.querySelector("#twotabsearchtextbox"),
      hasMainContent: !!document.querySelector(NORMAL_SEL),
      captchaElement: !!document.querySelector(WAF_ELEMENT_SEL),
      wafSource: !!document.querySelector(WAF_SOURCE_SEL),
      wafGlobal,
      text: ((document.body && document.body.textContent) || "").slice(0, 4500)
    };
  }

  // "captcha" | "continue" (tek düğmeli "alışverişe devam et" ara sayfası) | null
  L.detectVerification = () => {
    if (document.querySelector(CAPTCHA_SEL)) return "captcha"; // ucuz çıkış: eski captcha
    if (!document.body) return null;
    return classifyVerification(snapshotPage());
  };
  const isNormalPage = () => !L.detectVerification() && !!document.querySelector(NORMAL_SEL);

  function showBanner(text) {
    if (!document.body) return;
    let el = document.getElementById("oto-arama-verify");
    if (!el) {
      el = document.createElement("div");
      el.id = "oto-arama-verify";
      // pointer-events:none → sayfayla hiçbir etkileşimi engellemez/yakalamaz
      el.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#b12704;color:#fff;padding:12px 18px;border-radius:6px;font:14px/1.4 sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.4);max-width:560px;text-align:center;pointer-events:none";
      document.body.appendChild(el);
    }
    el.textContent = text;
  }
  const hideBanner = () => { const el = document.getElementById("oto-arama-verify"); if (el) el.remove(); };
  L.verifyBannerUp = () => !!document.getElementById("oto-arama-verify");

  // Sunucu captcha'da kiralanan işleri serbest bırakır; yerelde tuttuklarımızı da bırakıyoruz.
  // Okunmuş ama gönderilmemiş ürünler (pBuffer) ve gönderilemeyenler (outbox) SİLİNMEZ.
  async function dropLeasedWork() {
    const s = await get(["round", "ideas", "results", "kwMeta"]);
    const round = s.round || [];
    const results = { ...(s.results || {}) };
    const kwMeta = { ...(s.kwMeta || {}) };
    for (const r of round) if (r.source === "server") { delete results[r.keyword]; delete kwMeta[r.keyword]; }
    const update = {
      round: [], results, kwMeta, phase: "fetch", page: 1, resumeAt: null, primeTried: false, pageRetry: 0,
      pQueue: [], pCurrent: null, pPhase: "fetch", pResumeAt: null, pRetry: {}
    };
    const local = round.filter((r) => r.source === "local").map((r) => r.keyword);
    if (local.length) update.ideas = local.concat(s.ideas || []);
    await set(update);
  }

  let engaging = false;
  let polling = false;
  const resumeHooks = [];
  L.onResume = (fn) => { resumeHooks.push(fn); };

  async function reportHold() {
    const r = await bg({ type: "CAPTCHA_REPORT" });
    if (r.ok) {
      const { verifyHold } = await get("verifyHold");
      if (verifyHold) await set({ verifyHold: { ...verifyHold, reported: true } });
    } else log("Doğrulama sunucuya bildirilemedi (" + r.error + "), tekrar denenecek.");
    return r.ok;
  }

  async function engage(kind) {
    if (engaging) return;
    engaging = true;
    try {
      showBanner(HOLD_MESSAGE + (kind === "continue" ? " (alışverişe devam et sayfası)" : ""));
      const { verifyHold } = await get("verifyHold");
      if (!verifyHold) {
        // 1) çalışmayı durdur  2) sunucuya bildir  3) öne getir + bip
        await dropLeasedWork();
        await set({ verifyHold: { kind, at: Date.now(), url: location.href, reported: false }, pauseMsg: null });
        log(kind === "continue" ? "Amazon 'alışverişe devam et' ara sayfası çıktı — çalışma durdu, insan geçecek."
          : "Amazon doğrulaması (CAPTCHA) çıktı — çalışma durdu, insan geçecek.");
        await reportHold();
        bg({ type: "ATTENTION" });
      }
      startPolling();
    } finally { engaging = false; }
  }

  // Geçildi: sunucuya haber ver, nöbeti kaldır. Ağ yoksa tekrar denenir (false döner).
  async function release(callHooks) {
    const r = await bg({ type: "CAPTCHA_CLEARED" });
    if (!r.ok && !r.status) return false;
    await set({ verifyHold: null, pauseMsg: null });
    hideBanner();
    log("Amazon doğrulaması geçildi — eklenti taze iş alarak devam ediyor.");
    if (callHooks) for (const fn of resumeHooks) { try { fn(); } catch (e) {} }
    return true;
  }

  // 15 sn'de bir DOM'a BAKAR (okuma). Doğrulama öğeleri yok ve normal Amazon sayfası varsa insan geçmiş demektir.
  function startPolling() {
    if (polling) return;
    polling = true;
    (async () => {
      let tick = 0;
      try {
        while (L.alive()) {
          await sleep(POLL_MS);
          const s = await get(["running", "verifyHold"]);
          if (!s.verifyHold) { hideBanner(); break; }
          if (!s.running) { hideBanner(); break; }   // kullanıcı Durdur'a bastı; nöbet kaydı sonraki Başlat'ta temizlenir
          beat();                                     // bekçi bu sayfayı yenilemesin
          const kind = L.detectVerification();
          if (kind) {
            showBanner(HOLD_MESSAGE);
            tick++;
            if (!s.verifyHold.reported) await reportHold();
            if (tick % ATTENTION_EVERY === 0) bg({ type: "ATTENTION" });
            continue;
          }
          if (!isNormalPage()) continue;              // henüz başka bir ara sayfa
          if (await release(true)) break;
        }
      } finally { polling = false; }
    })();
  }

  // Döngülerin her turda sorduğu kapı: true → çalışma BEKLETİLİYOR, döngü durmalı.
  L.gate = async () => {
    const s = await get(["running", "verifyHold"]);
    if (!s.running) return false;
    const kind = L.detectVerification();
    if (kind) { await engage(kind); return true; }
    if (!s.verifyHold) return false;
    // Nöbet kayıtlı ama sayfa artık doğrulama değil
    if (!isNormalPage()) { showBanner(HOLD_MESSAGE); startPolling(); return true; }
    if (await release(false)) return false;
    startPolling();                                   // sunucuya ulaşılamadı: nöbet sürsün, yoklama tekrar dener
    return true;
  };

  // Yedek bip (ekran dışı belge açılamazsa): sayfadaki Web Audio. Tarayıcı otomatik sesi engellerse sessiz kalır.
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== "PAGE_BEEP") return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      osc.frequency.value = 880;
      osc.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
      setTimeout(() => ctx.close().catch(() => {}), 1000);
    } catch (e) { /* önemsiz */ }
  });

  // ---------------- zamanlayıcı kısılma ölçümü ----------------
  // Chrome gizli/arka plandaki sekmenin setTimeout'larını 1 sn yerine ~1 dk'ya çıkarabilir (RDP penceresi kapanınca
  // ya da Chrome-Baslat.bat ile açılmadıysa). Düz bir 1 sn'lik zamanlayıcının gerçekte ne kadar sürdüğünü ölçeriz:
  // son 5 ölçümün ortancası 3 kattan büyükse "kısılıyor". Arka plan bunu nabızda sunucuya bildirir (throttled).
  const DRIFT_TICK_MS = 1000;
  const DRIFT_KEEP = 5;
  const DRIFT_MIN_SAMPLES = 3;
  const DRIFT_FLUSH_MS = 30000;
  const driftRatios = [];
  let driftLast = Date.now();
  let driftFlushed = 0;
  const driftMedian = () => {
    const a = driftRatios.slice().sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)];
  };
  async function driftTick() {
    if (!L.alive()) return;                          // eklenti yenilendi: bu kopya durur
    const n = Date.now();
    driftRatios.push((n - driftLast) / DRIFT_TICK_MS);
    if (driftRatios.length > DRIFT_KEEP) driftRatios.shift();
    driftLast = n;
    // Kısılıyorsa her ölçümde (dakikada bir), değilse 30 sn'de bir yaz; yalnız çalışırken
    if (driftRatios.length >= DRIFT_MIN_SAMPLES && (n - driftFlushed >= DRIFT_FLUSH_MS || driftRatios[driftRatios.length - 1] > 3)) {
      driftFlushed = n;
      try {
        const { running } = await get(["running"]);
        if (running) await set({ timerDrift: { at: n, ratio: Math.round(driftMedian() * 10) / 10 } });
      } catch (e) { /* önemsiz */ }
    }
    setTimeout(driftTick, DRIFT_TICK_MS);
  }
  setTimeout(driftTick, DRIFT_TICK_MS);
})();
