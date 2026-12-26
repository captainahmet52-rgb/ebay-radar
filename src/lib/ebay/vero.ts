// VeRO / yasaklı marka kontrolü — eBay'in "Verified Rights Owner" programındaki
// marka sahipleri ilanı kaldırtır; tekrar eden kaldırmalar hesabı KAPATIR.
// Bu yüzden riskli markalı ürün eBay'e HİÇ gönderilmez (görsel/AI parası da harcanmaz).
//
// İki kaynak:
//   1) Kod içi temel liste (aşağıda) — dropshipping'de en sık şikâyet eden markalar
//   2) BlockedBrand tablosu — admin panelinden eklenen markalar
// Eşleşme: Amazon'daki MARKA alanı birebir → engel. Başlıkta geçmesi yalnız
// "ayırt edici" markalarda engel sayılır (ör. "Apple" elma sirkesinde de geçer → yalnız marka alanı).
// Not: Bu bir risk filtresidir, hukuki garanti değildir; liste zamanla büyütülür.

import { prisma } from "@/lib/prisma";

export interface VeroBrand {
  name: string;
  /** Başlıkta kelime olarak geçmesi de engel mi? (yalnız ayırt edici adlar) */
  titleMatch: boolean;
}

const B = (name: string, titleMatch = true): VeroBrand => ({ name, titleMatch });

/**
 * Amazon'un kendi (private label) markaları: başlıkta geçmesi yeterli. Hem VeRO listesi hem depo aday
 * süzgeci (buildCandidateWhere) AYNI listeyi kullanır; AI/görsel parası harcanmadan elenir.
 * "Presto!" ve yalın "Amazon" burada YOK (ortak kelime / "for Amazon Echo" başlıkları engellenmemeli).
 */
export const AMAZON_OWN_BRAND_PHRASES: readonly string[] = [
  "Amazon Basics",
  "AmazonBasics",
  "Amazon Essentials",
  "Amazon Commercial",
  "Amazon Collection",
  "Amazon Aware",
];

export const BUILTIN_VERO_BRANDS: VeroBrand[] = [
  // Elektronik / teknoloji
  B("Apple", false), B("Beats"), B("Bose"), B("Dyson"), B("GoPro"), B("Otterbox"), B("LifeProof"),
  B("Samsung", false), B("Sony", false), B("Nintendo"), B("PlayStation"), B("Xbox"), B("Garmin"),
  B("Fitbit"), B("JBL", false), B("Skullcandy"), B("Logitech", false), B("Ring", false), B("Arlo"),
  B("Canon", false), B("Nikon"), B("DJI"), B("Theragun"), B("Hyperice"), B("Oura"),
  // Moda / lüks / aksesuar
  B("Nike"), B("Adidas"), B("Under Armour"), B("Lululemon"), B("The North Face"), B("Patagonia"),
  B("Canada Goose"), B("UGG"), B("Crocs"), B("Converse"), B("Vans", false), B("New Balance"),
  B("Louis Vuitton"), B("Gucci"), B("Chanel"), B("Prada"), B("Hermes"), B("Burberry"), B("Versace"),
  B("Michael Kors"), B("Coach", false), B("Kate Spade"), B("Tory Burch"), B("Ralph Lauren"),
  B("Tommy Hilfiger"), B("Calvin Klein"), B("Rolex"), B("Cartier"), B("Tiffany"), B("Pandora", false),
  B("Swarovski"), B("Oakley"), B("Ray-Ban"), B("Fossil", false), B("Casio", false), B("Seiko"),
  B("Hydro Flask"), B("Yeti"), B("Stanley", false), B("Owala"), B("Contigo"),
  // Oyuncak / lisanslı karakter
  B("Lego"), B("Disney"), B("Marvel"), B("Star Wars"), B("Pokemon"), B("Pokémon"), B("Hello Kitty"),
  B("Sanrio"), B("Barbie"), B("Hot Wheels"), B("Mattel"), B("Hasbro"), B("Nerf"), B("Funko"),
  B("Harry Potter"), B("Paw Patrol"), B("Peppa Pig"), B("Bluey"), B("Squishmallows"), B("Jellycat"),
  B("Minecraft"), B("Fortnite"), B("Roblox"),
  // Ev / güzellik / diğer sık şikâyet edenler
  B("KitchenAid"), B("Le Creuset"), B("Vitamix"), B("Ninja", false), B("Keurig"), B("Nespresso"),
  B("Cricut"), B("Revlon", false), B("Olaplex"), B("CeraVe"), B("The Ordinary"), B("Philips Sonicare"),
  B("Oral-B"), B("Braun", false), B("Shark", false), B("iRobot"), B("Roomba"), B("Weber", false),
  B("Traeger"), B("Bissell"), B("Simplehuman"),
  // Spor ligleri / takımlar
  B("NFL"), B("NBA"), B("MLB"), B("NHL"), B("FIFA"), B("UEFA"),
  // Amazon'un kendi markaları
  ...AMAZON_OWN_BRAND_PHRASES.map((p) => B(p)),
  B("Solimo"),
  B("Presto!", false), // normalize → "presto": ortak kelime, yalnız marka alanı
  B("Amazon", false), // yalnız marka alanı; "for Amazon Echo" başlıkları engellenmez
  // Giyim / sık şikâyet eden markalar
  B("Hanes"), B("Dickies"), B("Carhartt"), B("Levi's"), B("Levis"), B("Levi Strauss"), B("Wrangler"),
  B("Fruit of the Loom"), B("Champion", false), B("Columbia", false), B("Timberland"), B("Skechers"),
  B("Reebok"), B("Puma", false), B("Asics"), B("Hoka"), B("Gildan", false), B("Jockey", false),
  B("Maidenform"), B("Bali", false), B("Spanx"), B("Fila", false), B("Lacoste"), B("Guess", false),
];

// Başlıkta görülünce markadan bağımsız engel (sahte/taklit beyanı)
const COUNTERFEIT_WORDS = /\b(replica|counterfeit|knock[- ]?off|fake|1:1 copy|inspired by|dupe)\b/i;

export function normalizeBrand(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface VeroCheck {
  blocked: boolean;
  matched: string | null;
  reason: string | null;
}

/** Saf kontrol: marka alanı + başlık, verilen marka listesine karşı. */
export function checkVeroRisk(
  product: { brand: string | null; title: string },
  brands: VeroBrand[]
): VeroCheck {
  if (COUNTERFEIT_WORDS.test(product.title)) {
    const word = product.title.match(COUNTERFEIT_WORDS)?.[0] ?? "";
    return { blocked: true, matched: word, reason: `Başlık taklit ürün ifadesi içeriyor ("${word}")` };
  }
  const brand = product.brand ? normalizeBrand(product.brand) : "";
  const title = ` ${normalizeBrand(product.title)} `;
  for (const b of brands) {
    const n = normalizeBrand(b.name);
    if (!n) continue;
    if (brand && (brand === n || brand.startsWith(`${n} `))) {
      return { blocked: true, matched: b.name, reason: `VeRO riskli marka: ${b.name}` };
    }
    if (b.titleMatch && new RegExp(` ${escapeRegex(n)} `).test(title)) {
      return { blocked: true, matched: b.name, reason: `Başlıkta VeRO riskli marka geçiyor: ${b.name}` };
    }
  }
  return { blocked: false, matched: null, reason: null };
}

/** Temel liste + admin'in eklediği markalarla kontrol; userId verilirse kullanıcının kendi listesi de. */
export async function checkVero(product: { brand: string | null; title: string }, userId?: string): Promise<VeroCheck> {
  const base = checkVeroRisk(product, await loadVeroBrands());
  if (base.blocked || !userId) return base;
  const own = checkVeroRisk(product, await loadUserBlockedBrands(userId));
  return own.blocked ? { ...own, reason: `Kendi yasaklı marka listende: ${own.matched}` } : own;
}

/** Kullanıcının kendi yasaklı markaları. */
export async function loadUserBlockedBrands(userId: string): Promise<VeroBrand[]> {
  const rows = await prisma.userBlockedBrand.findMany({ where: { userId }, select: { name: true } });
  return rows.map((r) => B(r.name, true));
}

/** Başlıkta listedeki markalardan biri tam kelime olarak geçiyor mu (saf; taklit kelimelerine bakmaz). */
export function titleHasBrand(title: string, brands: readonly VeroBrand[]): boolean {
  const t = ` ${normalizeBrand(title)} `;
  return brands.some((b) => {
    const n = normalizeBrand(b.name);
    return n !== "" && t.includes(` ${n} `);
  });
}

/** Temel liste + BlockedBrand tablosu. */
export async function loadVeroBrands(): Promise<VeroBrand[]> {
  const extra = await prisma.blockedBrand.findMany({ select: { name: true } });
  return [...BUILTIN_VERO_BRANDS, ...extra.map((e) => B(e.name, true))];
}
