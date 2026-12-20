// Riskli ürün süzgeci (SAF) — gıda, tıbbi/diş malzemesi ve yutulan takviye depoya girmez, eBay'e çıkmaz.
// Bunlar eBay'de kısıtlı/sorumluluk doğurur (hesap riski); dropshipping'e uygun değildir.
// Muhafazakâr: kategori YOLU parçalarıyla (tam ad) + kelime sınırlı başlık terimleriyle eşleşir; masum ürünler
// ("Food Storage Containers", "Dog Food Bowl", "Vitamin Organizer Pill Box", "Spice Rack"...) geçer.
// Bu bir risk filtresidir, hukuki garanti değildir; liste gerçek vakalarla büyütülür.

/** Kategori yolu parçaları (küçük harf, "&"→"and" sonrası). */
const RISKY_CATEGORY_SEGMENTS: readonly RegExp[] = [
  /^food and beverages?\b/,
  /^grocery\b/,
  /^gourmet food\b/,
  /\blab and dental\b/, // Medical, Lab & Dental Supplies · Healthcare, Lab & Dental
  /^dental (supplies|equipment)\b/,
  /\bvitamins? and (dietary|lifestyle|nutritional) supplements?\b/,
  /^(dietary|nutritional) supplements?$/,
  /^vitamins? and minerals$/,
];

/** Başlık terimleri (kelime sınırlı). "vitamin", "food", "dental", "spice", "surgical" TEK BAŞINA yok — masum ürünleri keser. */
const RISKY_TITLE_TERMS: readonly string[] = [
  // Gıda
  "kimchi", "fermented", "edible",
  // Yutulan takviye
  "dietary supplements?", "(multi)?vitamins? (capsules|tablets|gummies|softgels|supplements?|drops|powder)", "probiotics?",
  "gummies", "softgels?", "creatine", "collagen peptides",
  // Tıbbi / diş
  "zinc oxide eugenol", "tooth repair", "tooth filling", "endodontic", "hypodermic", "glucometer",
  "dental (cement|composite|impression|adhesive|resin|bonding|materials?|instruments?|anesthetic)",
];

const RISKY_TITLE_RE = new RegExp(`\\b(${RISKY_TITLE_TERMS.join("|")})\\b`, "i");

const normalize = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/\s+/g, " ").trim();

/**
 * Ürün riskliyse nedenini (kullanıcıya gösterilebilir Türkçe metin), değilse null döner.
 * @param categoryPath Rakip eBay kategori yolu ("A > B > C"); yoksa yalnız başlık bakılır.
 */
export function riskyProductReason(input: { title?: string | null; categoryPath?: string | null }): string | null {
  for (const raw of (input.categoryPath ?? "").split(">")) {
    const segment = normalize(raw);
    if (segment && RISKY_CATEGORY_SEGMENTS.some((re) => re.test(segment))) {
      return `Gıda/medikal/takviye kategorisi (${raw.trim()})`;
    }
  }
  const hit = RISKY_TITLE_RE.exec(input.title ?? "");
  if (hit) return `Gıda/medikal/takviye ürünü (başlıkta "${hit[1].toLowerCase()}")`;
  return null;
}
