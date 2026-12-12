// Ürün sayfasından okunan zengin nesneyi (product.js extractProduct) Lean sunucusunun
// beklediği sonuç biçimine çevirir. Arka plan bunları olduğu gibi gönderir.
//   product → POST /api/scanner/requests/results   {id, ok, result | error}
//   stock   → POST /api/scanner/stock/results       {productId, asin, title, imageUrl, priceText, ...}
// product sonucu hem Radar'ın okuduğu alanları (asin, title, price, currency, rating, reviews, brand,
// seller, prime, bsr, availability, inStock, images, weight, dimensions) hem de zengin alanların
// tamamını taşır.
(() => {
  const L = window.__lean;
  if (!L || L.mapProduct) return;

  const CURRENCY_CODES = { "$": "USD", "£": "GBP", "€": "EUR", "CA$": "CAD", "A$": "AUD", "¥": "JPY" };
  const MAX_RESULT_CHARS = 150000;
  const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
  const is404 = (item) => item.page_ok === false && item.page_note === "404";

  function currencyCode(item) {
    if (CURRENCY_CODES[item.currency]) return CURRENCY_CODES[item.currency];
    if (/\.co\.uk$/i.test(item.marketplace || "")) return "GBP";
    return item.currency || null;
  }

  // İş türü "product": ASIN sayfası verisi
  L.mapProduct = (job, item) => {
    if (!item.page_ok) {
      if (!is404(item)) return { kind: "product", body: { id: job.id, ok: false, error: cut(item.page_note || "okunamadı", 300) } };
      // Sayfa yok (404 / köpek sayfası): kesin bir sonuçtur, tekrar denenmesin
      return {
        kind: "product",
        body: {
          id: job.id, ok: true,
          result: { asin: job.asin, title: null, price: null, rating: null, reviews: null, inStock: false, notFound: true,
            page_ok: false, page_note: item.page_note, final_url: item.final_url, marketplace: item.marketplace,
            scanned_at: item.scanned_at, client_version: item.client_version }
        }
      };
    }
    if (item.error) return { kind: "product", body: { id: job.id, ok: false, error: cut("parse_error: " + item.error, 300) } };
    const radar = {
      asin: job.asin,
      title: item.title || null,
      price: item.price ?? null,
      currency: currencyCode(item),
      rating: item.rating ?? null,
      reviews: item.review_count ?? null,
      brand: item.brand || null,
      seller: item.sold_by || null,
      prime: !!item.prime,
      bsr: item.sales_rank ?? null,
      availability: item.availability_text || null,
      inStock: !!item.in_stock,
      images: item.images || [],
      weight: item.weight_text || null,
      dimensions: item.dimensions_text || null
    };
    let result = { ...item, ...radar };
    // Çok büyük sayfa: ağır ek alanları at, Radar alanları kalsın
    if (JSON.stringify(result).length > MAX_RESULT_CHARS) result = { ...result, details: undefined, bullet_points: undefined };
    return { kind: "product", body: { id: job.id, ok: true, result } };
  };

  // İş türü "stock": eBay fiyat/stok güncellemesi için buy-box okuması
  L.mapStock = (job, item) => {
    const hasBuyBox = !!item.buybox_present;
    const image = (item.images || [])[0];
    return {
      kind: "stock",
      body: {
        productId: job.productId,
        asin: job.asin,
        title: cut(item.title, 500),
        imageUrl: image && image.length <= 1000 ? image : null,
        // Yalnız buy-box fiyatı: "diğer satıcılar" fiyatı stok sayılmasın (oversell koruması)
        priceText: hasBuyBox ? cut(item.price_text, 60) : null,
        availabilityText: cut(item.availability_text, 300),
        hasBuyBox,
        buyingChoicesOnly: !hasBuyBox && !!item.see_all_buying_options,
        notFound: is404(item),
        // product.js'in buy-box Prime sinyalleri (ikon / teslimat metni / Prime satırı).
        // Buy-box yoksa Prime bilgisi anlamsız → gönderme (undefined JSON'a girmez)
        isPrime: hasBuyBox ? !!item.prime : undefined
      }
    };
  };
})();
