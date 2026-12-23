/** Her fiziksel katalog ürünü için ayrı üretim ve SEO yönlendirmesi. */
import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";

type Prompt = { subject: string; detail: string; seo: string };
const row = (subject: string, detail: string, seo: string): Prompt => ({ subject, detail, seo });
export const ETSY_PRODUCT_PROMPTS: Record<string, Record<string, Prompt>> = {
  "Punch Needle": {
    "Tek Taraflı Anahtarlık": row("flat single-sided punch needle keychain", "one embroidered face, neat finished back and secure metal key ring", "punch needle keychain, embroidered keyring"),
    "Yastık kılıfı": row("punch needle pillow cover", "finished textile cover with an envelope opening and raised yarn motif on the front", "punch needle pillow cover, textured cushion"),
    "4'lü bardak altlığı": row("set of four punch needle coasters", "four separate round coasters, each 12 cm wide, with dense low-profile loops and finished edges", "punch needle coaster set, four textile coasters"),
    Broş: row("cohesive set of four flat punch needle brooches", "four distinct 2D embroidered motifs, each with neat edges and a pin back; never stuffed toys", "punch needle brooches, embroidered pins"),
    "2'li mousepad seti": row("set of two punch needle mouse pads", "two separate flat mouse pads with stable backing, smooth tracking areas and finished edges", "punch needle mousepad set, two yarn desk pads"),
    "3 parça kitap ayracı": row("three-piece punch needle bookmark set", "three slim flat textile bookmarks with finished edges and short secure top loops", "punch needle bookmark set, three textile markers"),
    Tablo: row("square punch needle wall art", "25 by 25 cm textile artwork with a firm backing and finished hanging edge", "punch needle wall art, square yarn picture"),
    "Kapı süsü": row("punch needle door hanging", "20 cm textile hanging with a firm backing and a sturdy top loop", "punch needle door decor, textile hanging"),
    Ayna: row("punch needle framed mirror", "28 to 32 cm round mirror in a firm punch needle textile frame, with a secure wall hanger", "punch needle mirror, framed textile wall mirror"),
    "Köpek tasması": row("punch needle dog collar", "adjustable XS to XL collar with a strong woven base, smooth lining and secure metal buckle; embroidery stays clear of hardware", "punch needle dog collar, embroidered pet accessory"),
    "Yılbaşı ağacı süsü": row("punch needle tree ornament", "lightweight flat textile ornament with a finished edge and a securely attached hanging loop", "punch needle tree ornament, yarn holiday decor"),
    "Valiz kılıfı": row("punch needle luggage cover", "stretch textile cover with reinforced seams, handle openings and restrained embroidery away from openings", "punch needle luggage cover, embroidered suitcase cover"),
    "Bebek mama önlüğü": row("punch needle baby feeding bib", "soft washable bib with a smooth food-safe lining, secure fabric ties and no beads or small parts", "punch needle baby bib, textile feeding apron"),
  },
  Crochet: {
    Anahtarlık: row("crochet keychain", "one compact stitched motif with a securely attached metal key ring", "crochet keychain, handmade yarn keyring"),
    Amigurumi: row("crochet amigurumi figure", "one soft stuffed figure with tight even stitches and securely embroidered features", "crochet amigurumi, handmade yarn figure"),
    Dönence: row("crochet nursery mobile", "lightweight stitched shapes securely suspended from a balanced wooden ring, for display well beyond a baby's reach", "crochet nursery mobile, yarn baby room decor"),
    "4'lü bardak altlığı": row("set of four crochet coasters", "four separate flat stitched coasters with even edges and a stable tabletop profile", "crochet coaster set, four yarn drink mats"),
    "Araba aksesuarı": row("crochet rearview mirror accessory", "one lightweight stitched hanging ornament attached with a short secure loop", "crochet car mirror charm, yarn auto accessory"),
    "Koltuk aksesuarı": row("crochet sofa accessory", "one soft decorative cushion cover with a finished closure and durable yarn stitches", "crochet sofa decor, handmade couch accessory"),
    "Mendil kutusu kılıfı": row("crochet tissue box cover", "open-bottom fitted cover with a wide reinforced tissue opening and neat stitches", "crochet tissue box cover, yarn home accessory"),
    "Termos kılıfı": row("crochet thermos sleeve", "close-fitting stitched sleeve with a reinforced base and clear access to the lid", "crochet thermos sleeve, yarn bottle cover"),
    "Amigurumi havluluk": row("amigurumi crochet towel holder", "soft stitched character fixed to a sturdy hanging loop with a practical towel opening", "amigurumi towel holder, crochet kitchen decor"),
    "Amigurumi poşetlik": row("amigurumi crochet bag holder", "stitched character cover with a roomy fabric storage body and elastic access openings", "amigurumi bag holder, crochet grocery organizer"),
    "Araç organizatörü": row("crochet car organizer", "firm stitched organizer with broad pockets and secure seat or headrest ties", "crochet car organizer, yarn vehicle storage"),
    "Telefon askısı": row("crochet phone strap", "durable closely stitched wrist strap with reinforced attachment loops", "crochet phone strap, yarn wrist lanyard"),
    "Noel çorabı": row("crochet Christmas stocking", "soft stocking with a roomy heel and toe, reinforced hanging loop and sturdy cuff", "crochet Christmas stocking, yarn holiday sock"),
    "Parmaksız eldiven": row("crochet fingerless gloves", "a wearable pair with matching thumb openings, ribbed cuffs and flexible stitches", "crochet fingerless gloves, handmade wrist warmers"),
    "Çıt çıt toka (çift)": row("pair of crochet snap hair clips", "two matching stitched covers secured to metal snap clips with no loose small decorations", "crochet snap hair clips, pair of yarn barrettes"),
    "Çiçekli kitap ayracı": row("crochet flower bookmark", "flat stitched bookmark with one securely attached flower and a slim page-safe body", "crochet flower bookmark, yarn page marker"),
    "Amigurumi isim girlandı": row("crochet amigurumi name garland", "large stitched letters securely joined along a sturdy cord with evenly spaced soft figures", "crochet name garland, amigurumi nursery banner"),
    "İsimli kapı çelengi": row("crochet personalized door wreath", "firm circular base with stitched name letters securely attached across the front", "crochet name wreath, yarn door decor"),
    "Amigurumi perde tutacağı": row("amigurumi crochet curtain tieback", "soft stitched figure attached to a strong, securely fastened curtain tie", "amigurumi curtain tieback, crochet window decor"),
  },
  "3D": ETSY_3D_PRODUCT_PROMPTS,
  "Metal Wall Art": {
    "Metal Pano": row("laser-cut metal wall panel", "one flat powder-coated steel panel with connected cut shapes and two sturdy mounting holes", "metal wall panel, laser cut steel art"),
    "Metal masa saati": row("metal tabletop clock", "18 cm stable metal clock with clear numerals, readable hands and a fitted battery movement", "metal tabletop clock, steel desk timepiece"),
    "Metal duvar saati": row("metal wall clock", "40 cm lightweight cut-steel clock face with readable hands and a secure wall mount", "metal wall clock, cut steel timepiece"),
    "Metal anahtar askısı": row("metal key holder", "30 cm wall-mounted steel rail with rounded hooks and two secure mounting points", "metal key holder, steel wall key rack"),
    "Metal peçetelik": row("metal napkin holder", "15 cm bent steel holder with a stable base and smooth rounded edges", "metal napkin holder, steel table accessory"),
    "Metal nihale": row("metal trivet", "20 cm heat-resistant steel hot pad with a stable open frame and smooth feet", "metal trivet, steel hot pad"),
    "Metal bahçe süsü": row("metal garden stake", "50 cm weather-resistant steel silhouette with a sturdy pointed ground stake", "metal garden stake, steel outdoor ornament"),
    "Metal telefon standı": row("metal phone stand", "14 cm stable steel stand with a broad phone rest and cable clearance", "metal phone stand, steel desk holder"),
    "Metal masa biblosu": row("metal tabletop silhouette", "18 cm freestanding steel silhouette with a wide stable base and smooth cut edges", "metal tabletop sculpture, steel desk decor"),
  },
  "Cam Kesim": {
    "Kesme tahtası": row("tempered glass cutting board", "flat printed tempered glass board with polished safe edges and four non-slip feet", "tempered glass cutting board, printed glass kitchen board"),
    "Cam saat": row("printed glass wall clock", "round glass clock offered in 26, 36 or 51 cm sizes, with readable hands and fitted clock movement", "printed glass wall clock, glass timepiece"),
    "Cam tablo": row("printed glass wall art", "glass artwork offered in 30 by 45, 40 by 60 or 50 by 75 cm sizes with polished edges and secure wall fittings", "printed glass wall art, glass picture panel"),
  },
  Tufted: {
    "Tufted yastık": row("tufted pillow", "soft filled cushion with a simple broad tufted face, reinforced seams and washable fabric back", "tufted pillow, yarn cushion"),
    "Tufted mousepad seti": row("tufted mousepad set", "two flat tufted desk pads with non-slip backing and smooth low pile across the tracking surface", "tufted mousepad set, yarn desk pads"),
    "Tufted yer halısı": row("tufted floor rug", "flat low-pile rug with broad simple shapes, bound edges and non-slip backing", "tufted floor rug, yarn area rug"),
    "Tufted ayna": row("tufted framed mirror", "wall mirror in a firm low-pile tufted frame with a secure hanger", "tufted mirror, yarn framed wall mirror"),
  },
  Rattan: {
    "Dekoratif piknik sepeti": row("woven rattan picnic basket", "30 cm lidded basket with a firm woven body, hinged lid and strong arched handle", "rattan picnic basket, woven picnic hamper"),
    "Büyük rattan ayna": row("large rattan framed mirror", "large wall mirror in a broad handwoven rattan frame with secure wall fittings", "large rattan mirror, woven wall mirror"),
    "Rattan ayna": row("round rattan mirror", "30 cm round mirror in a close-woven rattan frame with a secure hanger", "rattan mirror, woven round wall mirror"),
    "Rattan kapı süsü": row("woven rattan door wreath", "lightweight circular rattan ring with a sturdy hanging loop", "rattan door wreath, woven door decor"),
    "Rattan lamba": row("rattan table lamp", "woven shade fitted to a stable base with a realistic socket, insulated cable and switch", "rattan table lamp, woven lighting"),
    "Asılı saksılık": row("hanging rattan planter", "45 cm woven hanging basket with a stable plant pot cradle and reinforced suspension loops", "rattan hanging planter, woven plant holder"),
    "Rattan yatak başlığı": row("woven rattan headboard", "lightweight framed woven panel with smooth edges and secure bed-frame fixing points", "rattan headboard, woven bed panel"),
    "Sunum tepsisi": row("round rattan serving tray", "30 cm flat woven tray with a firm base and two sturdy integrated handles", "rattan serving tray, woven table tray"),
    "Çok amaçlı sepet": row("woven rattan storage basket", "45 cm sturdy open basket with an even rim and reinforced side handles", "rattan storage basket, woven utility basket"),
    "Şeker sepeti": row("woven rattan candy basket", "small food-safe lined basket with a firm base and smooth woven rim", "rattan candy basket, woven sweet bowl"),
    "Saçaklı tavan lambası": row("fringed rattan ceiling lamp", "70 to 80 cm woven shade with securely attached short fringe, realistic socket, insulated cable and ceiling fitting", "rattan ceiling lamp, fringed woven pendant"),
    "Ayıcık tavan lambası": row("bear-shaped rattan ceiling lamp", "30 cm rounded woven shade with realistic socket, insulated cable and ceiling fitting", "rattan bear ceiling lamp, woven pendant light"),
  },
  Makrome: { "Makrome anahtarlık": row("macrame keychain", "compact cotton cord knotwork with a secure metal key ring and short tidy ends", "macrame keychain, cotton cord keyring") },
  "Ahşap ve Mermer": {
    "Mermer lavabo dolabı": row("marble vanity cabinet", "bathroom cabinet with a polished marble top, sealed wood body and stable plumbing clearance", "marble vanity cabinet, stone bathroom storage"),
    "Ahşap duvar rafı": row("wood wall shelf", "solid wood shelf with smooth sealed surfaces and two sturdy wall brackets", "wood wall shelf, timber storage ledge"),
    "El boyama ahşap duvar rafı": row("hand-painted wood wall shelf", "solid wood shelf with a durable hand-painted finish, smooth edges and sturdy wall brackets", "hand painted wood shelf, painted timber ledge"),
  },
  "Gümüş Takı": { "Gümüş kolye": row("sterling silver necklace", "925 sterling silver chain with a securely attached simple pendant and polished clasp", "sterling silver necklace, silver pendant jewelry") },
  Tshirt: { "POD tasarımları": row("original graphic t-shirt", "one original printable graphic on a plain shirt, without brand marks or copyrighted characters", "graphic t shirt, original wearable art") },
};

export function etsyProductPrompt(category: string, subCategory: string) {
  const prompt = ETSY_PRODUCT_PROMPTS[category]?.[subCategory];
  if (!prompt) throw new Error(`Etsy ürün promptu eksik: ${category} / ${subCategory}`);
  return prompt;
}
