export const CHINA_CATALOG: { name: string; searches: { name: string; query: string; words: string[] }[] }[] = [
  { name: "Parti ve Doğum Günü", searches: [
    { name: "Balon süsleri", query: "balloon garland kit", words: ["balon", "balloon"] },
    { name: "Pasta süsü", query: "cake topper", words: ["pasta sus", "pasta ustu", "kek topper", "kek sus", "cupcake sus", "cake topper", "cupcake topper"] },
    { name: "Parti bayrağı", query: "party banner", words: ["afis", "banner", "bayrak", "flama", "arka plan", "fonu", "backdrop"] },
    { name: "Parti hediyelikleri", query: "party favors", words: ["hediyelik", "parti hediye", "favor"] },
    { name: "Masa süsleri", query: "party table decorations", words: ["masa sus", "masa ortu", "masa takim", "tabak", "pecete", "sofra", "table decor"] },
  ] },
  { name: "Düğün ve Nişan", searches: [
    { name: "Nedime hediyesi", query: "bridesmaid gift", words: ["nedime", "bridesmaid"] },
    { name: "Düğün masa süsü", query: "wedding table decor", words: ["masa sus", "masa dekor", "masa numara", "table decor", "centerpiece"] },
    { name: "Gelin saç aksesuarı", query: "bridal hair accessories", words: ["gelin sac", "sac aksesuar", "sac tok", "duvak", "hair"] },
    { name: "Nikah şekeri", query: "wedding favors", words: ["nikah seker", "hediyelik", "dugun hediye", "favor"] },
  ] },
  { name: "Takı", searches: [
    { name: "Kolye", query: "dainty necklace", words: ["kolye", "gerdanlik", "necklace"] },
    { name: "Küpe", query: "statement earrings", words: ["kupe", "earring"] },
    { name: "Bileklik", query: "beaded bracelet", words: ["bilekli", "bilezik", "bracelet"] },
    { name: "Yüzük", query: "stackable rings", words: ["yuzuk", "yuzug", "ring"] },
    { name: "Halhal", query: "anklet", words: ["halhal", "ayak bile", "anklet"] },
  ] },
  { name: "Kupa ve Seramik", searches: [
    { name: "Kupa", query: "ceramic mug", words: ["kupa", "fincan", "mug"] },
    { name: "Cam bardak", query: "glass tumbler with straw", words: ["bardak", "bardag", "tumbler"] },
    { name: "Matcha seti", query: "matcha bowl set", words: ["matcha"] },
    { name: "Tabak", query: "ceramic plate", words: ["tabak", "tabag", "plate"] },
  ] },
  { name: "Ev Dekoru", searches: [
    { name: "Vazo", query: "ceramic vase", words: ["vazo", "vase"] },
    { name: "Duvar süsü", query: "wall hanging decor", words: ["duvar sus", "duvar dekor", "duvara as", "wall hanging"] },
    { name: "Masa lambası", query: "table lamp", words: ["lamba", "abajur", "lamp"] },
    { name: "Dekoratif tepsi", query: "decorative tray", words: ["tepsi", "tray"] },
    { name: "Kırlent kılıfı", query: "throw pillow cover", words: ["kirlent", "yastik", "pillow"] },
  ] },
  { name: "Mumluk ve Tütsülük", searches: [
    { name: "Mumluk", query: "candle holder", words: ["mumluk", "samdan", "candle holder", "candlestick"] },
    { name: "Tütsülük", query: "incense holder", words: ["tutsu", "incense"] },
    { name: "Mum eritici", query: "wax melt warmer", words: ["mum erit", "balmumu erit", "eritici", "wax"] },
    { name: "Tealight mumluk", query: "tealight holder", words: ["tealight", "tea light", "mumluk"] },
  ] },
  { name: "Çanta ve Anahtarlık", searches: [
    { name: "Bez çanta", query: "tote bag", words: ["bez canta", "kanvas canta", "tote"] },
    { name: "Çapraz çanta", query: "crossbody bag", words: ["capraz", "crossbody", "omuz canta", "postaci canta"] },
    { name: "Bozuk para cüzdanı", query: "coin purse", words: ["bozuk para", "cuzdan", "coin purse", "wallet"] },
    { name: "Çanta süsü", query: "bag charm", words: ["canta sus", "canta charm", "canta aksesuar", "bag charm"] },
    { name: "Anahtarlık", query: "keychain", words: ["anahtarli", "keychain", "key chain"] },
  ] },
  { name: "Evcil Hayvan", searches: [
    { name: "Köpek tasması", query: "dog collar", words: ["tasma", "collar"] },
    { name: "Kedi oyuncağı", query: "cat toy", words: ["kedi oyun", "kedi top", "cat toy"] },
    { name: "Evcil hayvan bandanası", query: "pet bandana", words: ["bandana"] },
    { name: "Mama kabı", query: "pet bowl", words: ["mama kab", "mama kase", "su kab", "besle", "pet bowl"] },
  ] },
  { name: "Kırtasiye ve Sticker", searches: [
    { name: "Sticker", query: "sticker sheet", words: ["sticker", "cikartma", "etiket"] },
    { name: "Washi bant", query: "washi tape", words: ["washi", "bant", "tape"] },
    { name: "Defter", query: "journal notebook", words: ["defter", "notebook", "journal"] },
    { name: "Mühür", query: "wax seal stamp", words: ["muhur", "damga", "wax seal"] },
    { name: "Kitap ayracı", query: "bookmark", words: ["ayrac", "bookmark"] },
  ] },
];
export const CHINA_CATEGORY_NAMES: string[] = CHINA_CATALOG.map((item) => item.name);
export function isChinaCategory(name: string): boolean { return CHINA_CATEGORY_NAMES.includes(name); }
export function chinaSearchKey(query: string): string { return `ara-${query.replace(/ /g, "-")}`; }
export function chinaSearch(key: string): { query: string; words: string[]; siblings: string[][] } | null {
  for (const { searches } of CHINA_CATALOG) {
    const found = searches.find((search) => chinaSearchKey(search.query) === key);
    if (!found) continue;
    const siblings = searches.filter((search) => search !== found).map((search) => search.words);
    return { query: found.query, words: found.words, siblings };
  }
  return null;
}
