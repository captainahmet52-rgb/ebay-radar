// eRank sayfasının kendi isteklerine gelen cevapları kenara yazar (sayfayı değiştirmez).
// background.js › collect() buradan okur. Ayrıştırma sunucuda (src/lib/etsy/erank-core.ts).
(() => {
  if (window.__leanErank) return;
  const cap = (window.__leanErank = { got: {}, status: {}, quota: null });

  const findQuota = (v, depth = 0) => {
    if (!v || typeof v !== "object" || depth > 5) return null;
    const k = v.keyword_tool;
    if (k && typeof k === "object" && Number.isFinite(Number(k.feature_quota))) {
      return { used: Number(k.current_usage) || 0, limit: Number(k.feature_quota), exceeded: k.quota_exceeded === true || k.can_search === false };
    }
    for (const x of Object.values(v)) { const q = findQuota(x, depth + 1); if (q) return q; }
    return null;
  };
  cap.findQuota = findQuota;

  const open = XMLHttpRequest.prototype.open;
  const setHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    try { this.__lean = { url: new URL(url, location.href), headers: {} }; } catch { this.__lean = null; }
    this.addEventListener("load", () => {
      const m = this.__lean;
      if (!m || m.url.host !== location.host || !m.url.pathname.startsWith("/api/")) return;
      const name = (m.url.pathname.match(/^\/api\/keyword-tool\/(stats|related-searches|near-matches)$/) || [])[1];
      try {
        const text = this.responseType === "" || this.responseType === "text" ? this.responseText : JSON.stringify(this.response);
        if (name) cap.status[name] = this.status;
        if (!name && !text.includes("feature_quota")) return;
        const data = JSON.parse(text);
        cap.quota = findQuota(data) || cap.quota;
        if (name && this.status === 200) {
          cap.got[name] = { keyword: m.url.searchParams.get("keyword"), url: m.url.href, headers: m.headers, data };
        }
      } catch { /* JSON değil */ }
    });
    return open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (this.__lean && !/correlation/i.test(k)) this.__lean.headers[k] = v;
    return setHeader.call(this, k, v);
  };
})();
