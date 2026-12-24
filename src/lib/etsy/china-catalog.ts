export const CHINA_CATALOG: { name: string; searches: { name: string; query: string }[] }[] = [
  { name: "Parti ve Doğum Günü", searches: [{ name: "Balon süsleri", query: "balloon garland kit" }, { name: "Pasta süsü", query: "cake topper" }, { name: "Parti bayrağı", query: "party banner" }, { name: "Parti hediyelikleri", query: "party favors" }, { name: "Masa süsleri", query: "party table decorations" }] },
  { name: "Düğün ve Nişan", searches: [{ name: "Nedime hediyesi", query: "bridesmaid gift" }, { name: "Düğün masa süsü", query: "wedding table decor" }, { name: "Gelin saç aksesuarı", query: "bridal hair accessories" }, { name: "Nikah şekeri", query: "wedding favors" }] },
  { name: "Takı", searches: [{ name: "Kolye", query: "dainty necklace" }, { name: "Küpe", query: "statement earrings" }, { name: "Bileklik", query: "beaded bracelet" }, { name: "Yüzük", query: "stackable rings" }, { name: "Halhal", query: "anklet" }] },
  { name: "Kupa ve Seramik", searches: [{ name: "Kupa", query: "ceramic mug" }, { name: "Cam bardak", query: "glass tumbler with straw" }, { name: "Matcha seti", query: "matcha bowl set" }, { name: "Tabak", query: "ceramic plate" }] },
  { name: "Ev Dekoru", searches: [{ name: "Vazo", query: "ceramic vase" }, { name: "Duvar süsü", query: "wall hanging decor" }, { name: "Masa lambası", query: "table lamp" }, { name: "Dekoratif tepsi", query: "decorative tray" }, { name: "Kırlent kılıfı", query: "throw pillow cover" }] },
  { name: "Mumluk ve Tütsülük", searches: [{ name: "Mumluk", query: "candle holder" }, { name: "Tütsülük", query: "incense holder" }, { name: "Mum eritici", query: "wax melt warmer" }, { name: "Tealight mumluk", query: "tealight holder" }] },
  { name: "Çanta ve Anahtarlık", searches: [{ name: "Bez çanta", query: "tote bag" }, { name: "Çapraz çanta", query: "crossbody bag" }, { name: "Bozuk para cüzdanı", query: "coin purse" }, { name: "Çanta süsü", query: "bag charm" }, { name: "Anahtarlık", query: "keychain" }] },
  { name: "Evcil Hayvan", searches: [{ name: "Köpek tasması", query: "dog collar" }, { name: "Kedi oyuncağı", query: "cat toy" }, { name: "Evcil hayvan bandanası", query: "pet bandana" }, { name: "Mama kabı", query: "pet bowl" }] },
  { name: "Kırtasiye ve Sticker", searches: [{ name: "Sticker", query: "sticker sheet" }, { name: "Washi bant", query: "washi tape" }, { name: "Defter", query: "journal notebook" }, { name: "Mühür", query: "wax seal stamp" }, { name: "Kitap ayracı", query: "bookmark" }] },
];
export const CHINA_CATEGORY_NAMES: string[] = CHINA_CATALOG.map((item) => item.name);
export function isChinaCategory(name: string): boolean { return CHINA_CATEGORY_NAMES.includes(name); }
export function chinaSearchKey(query: string): string { return `ara-${query.replace(/ /g, "-")}`; }
export function chinaSearchQuery(key: string): string | null {
  return CHINA_CATALOG.flatMap((item) => item.searches).find((search) => chinaSearchKey(search.query) === key)?.query ?? null;
}
