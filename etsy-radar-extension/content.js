(function () {
  "use strict";
  chrome.runtime.sendMessage({ type: "PAGE_READY", url: location.href });
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "READ") return;
    const match = message.job.type === "match";
    const parser = match ? globalThis.LeanAliParse : globalThis.LeanEtsyParse;
    if (!parser) return;
    (async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000 + Math.random() * 2000));
      const steps = 4 + Math.floor(Math.random() * 5);
      for (let i = 0; i < steps; i++) {
        window.scrollTo(0, Math.min(document.body.scrollHeight, (i + 1) * window.innerHeight));
        await new Promise((resolve) => setTimeout(resolve, 250 + Math.random() * 350));
      }
      window.scrollTo(0, 0);
      const blocked = parser.isBlocked(document);
      const result = blocked ? { blocked: true } : match
        ? { type: "match", matchId: message.job.matchId, items: parser.parseSearch(document) }
        : message.job.type === "search"
          ? { type: "search", category: message.job.category, subCategory: message.job.subCategory, listings: parser.parseSearch(document) }
          : { type: "shop", shopName: message.job.shopName, ...parser.parseShop(document) };
      chrome.runtime.sendMessage({ type: "PAGE_RESULT", jobId: message.job.id, result });
    })();
  });
})();
