(function () {
  "use strict";
  const sleep = (min, spread) => new Promise((resolve) => setTimeout(resolve, min + Math.random() * spread));
  // Gizli sekmede zamanlayıcılar 1 sn'ye yavaşlar; sınırlar adım sayısıyla değil saatle ölçülür.
  async function waitFor(selector, ms) {
    const end = Date.now() + ms;
    while (!document.querySelector(selector) && Date.now() < end) await sleep(300, 200);
  }
  // Kartlar kaydırdıkça yüklenir: 60 karta, 45 sn'ye ya da sayfa sonunda 12 sn yeni kart gelmeyene kadar.
  async function loadCards(parser) {
    const end = Date.now() + 45000;
    let count = 0, unchangedAt = Date.now();
    while (Date.now() < end && count < 60) {
      window.scrollBy(0, window.innerHeight * 0.8);
      await sleep(500, 400);
      const now = parser.parseSearch(document).length;
      const bottom = window.scrollY + window.innerHeight >= document.body.scrollHeight - 2;
      if (now > count || !bottom) unchangedAt = Date.now();
      else if (Date.now() - unchangedAt >= 12000) break;
      // Geri çıkmak, sonraki adımda sayfa sonu yüklemesini yeniden tetikler.
      else window.scrollBy(0, -window.innerHeight / 2);
      count = Math.max(count, now);
    }
  }
  async function browse() {
    const steps = 4 + Math.floor(Math.random() * 5);
    for (let i = 0; i < steps; i++) {
      window.scrollTo(0, Math.min(document.body.scrollHeight, (i + 1) * window.innerHeight));
      await sleep(250, 350);
    }
  }
  async function loadReviews() {
    await waitFor('[class*="reviewer--rating--"], [class*="reviewer--reviews--"], [class*="reviewer--sold--"], #nav-review', 15000);
    const section = document.querySelector("#nav-review");
    if (!section) return;
    section.scrollIntoView();
    await waitFor('[class*="filter--filterItem--"]', 10000);
  }
  chrome.runtime.sendMessage({ type: "PAGE_READY", url: location.href });
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "READ") return;
    const match = message.job.type === "match", review = message.job.type === "review";
    const parser = match ? (message.job.source === "1688" ? globalThis.Lean1688Parse : globalThis.LeanAliParse) : review ? globalThis.LeanAliParse : globalThis.LeanEtsyParse;
    if (!parser) return;
    (async () => {
      await sleep(2000, 2000);
      if (match) await loadCards(parser);
      else if (review) await loadReviews();
      else await browse();
      window.scrollTo(0, 0);
      let result;
      if (parser.isBlocked(document)) result = { blocked: true };
      else if (match) result = { type: "match", matchId: message.job.matchId, items: parser.parseSearch(document) };
      else if (review) result = { type: "review", productId: message.job.productId, ...(parser.parseReview(document) || { failed: true }) };
      else if (message.job.type === "search") result = { type: "search", category: message.job.category, subCategory: message.job.subCategory, listings: parser.parseSearch(document) };
      else result = { type: "shop", shopName: message.job.shopName, ...parser.parseShop(document) };
      chrome.runtime.sendMessage({ type: "PAGE_RESULT", jobId: message.job.id, result });
    })();
  });
})();
