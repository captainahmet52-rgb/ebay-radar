(function () {
  "use strict";
  chrome.runtime.sendMessage({ type: "PAGE_READY", url: location.href });
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "READ") return;
    (async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000 + Math.random() * 2000));
      const steps = 4 + Math.floor(Math.random() * 5);
      for (let i = 0; i < steps; i++) {
        window.scrollTo(0, Math.min(document.body.scrollHeight, (i + 1) * window.innerHeight));
        await new Promise((resolve) => setTimeout(resolve, 250 + Math.random() * 350));
      }
      window.scrollTo(0, 0);
      const blocked = globalThis.LeanEtsyParse.isBlocked(document);
      const result = blocked ? { blocked: true } : message.job.type === "search"
        ? { type: "search", category: message.job.category, subCategory: message.job.subCategory, listings: globalThis.LeanEtsyParse.parseSearch(document) }
        : { type: "shop", shopName: message.job.shopName, ...globalThis.LeanEtsyParse.parseShop(document) };
      chrome.runtime.sendMessage({ type: "PAGE_RESULT", jobId: message.job.id, result });
    })();
  });
})();
