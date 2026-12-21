/** soon: platform henüz yayında değil; seçicide "Hazırlanıyor" rozeti çıkar ve metinler "yakında" der. */
export const PLATFORMS = [
  { key: "ebay", name: "eBay", c: "sky", soon: false },
  { key: "amazon", name: "Amazon", c: "cap", soon: true },
  { key: "etsy", name: "Etsy", c: "rose", soon: false },
  { key: "shopify", name: "Shopify", c: "tag", soon: true },
] as const;
