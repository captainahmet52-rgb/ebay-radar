import { ETSY_3D_PRODUCTS } from "@/lib/etsy/3d-products";
import { ETSY_SIMPLE_MANUFACTURING_GUIDANCE } from "@/lib/etsy/manufacturing-guidance";

/** Sıra ETSY_3D_PRODUCTS ile birebirdir. İngilizce ad, üretim ve SEO promptunda kullanılır. */
const ENGLISH_PRODUCTS = [
  "pencil holder", "phone stand", "soap dish", "headphone stand", "four-piece coaster set",
  "keychain", "eyeglasses stand", "plant pot", "decorative figurine", "toothbrush holder",
  "candy dish", "handbag", "bookend", "business card holder", "bookmark", "cable clip",
  "sticky note box", "tablet stand", "desktop organizer", "letter holder", "paper clip dish",
  "remote control stand", "paperweight", "game controller stand", "smartwatch stand",
  "photo and card holder", "desk nameplate", "jewelry tray", "ring holder", "earring display",
  "necklace hanger", "makeup brush holder", "bracelet display", "lipstick holder",
  "cotton pad box", "comb and brush holder", "hair clip stand", "razor stand",
  "perfume tray", "wristwatch stand", "dried flower vase", "wall hook", "key rack",
  "small wall shelf", "doorstop", "photo frame", "napkin holder", "lidded storage box",
  "piggy bank", "geometric animal sculpture", "wall mask", "miniature bust sculpture",
  "door nameplate", "vinyl record stand", "hat stand", "medal hanger",
  "set of four napkin rings", "egg cup", "spoon rest", "tea bag dish", "toothpick holder",
  "cookie cutter", "paper towel holder", "fruit bowl", "wine bottle stand",
  "hanging planter", "coaster storage box", "wall planter", "plant pot saucer",
  "three-piece succulent planter set", "five-piece plant label set", "air plant holder",
  "bird feeder", "plant pot riser", "birdhouse", "Christmas ornament",
  "Christmas tree topper star", "garden gnome", "tissue box cover", "makeup organizer",
  "tic tac toe game", "personalized at-home T-shirt print item", "yarn bowl",
  "board game token bowl", "spool stand", "paintbrush holder", "guitar pick box",
  "wall-mounted headphone hanger", "guitar wall hanger", "Easter egg decoration",
  "cake topper", "pumpkin decoration", "wedding table number", "heart-shaped gift box",
  "recipe card stand", "mug hanger", "tooth fairy box", "playing card box",
  "pencil topper figurine", "single-piece toy car", "toilet paper holder", "bathroom cup",
  "wall-mounted sunglasses hanger", "jewelry box", "headband stand", "desk bag hook",
  "shoehorn", "page holder ring", "banana hanger", "six-piece drink marker set",
  "earphone cable winder", "tablet stylus stand", "two-piece cable protector set",
  "mini garden tool set", "moon and star wall decoration", "squirrel feeder",
  "car cupholder organizer", "abstract wave sculpture", "three-piece spinning top set",
  "balancing stones game", "five-piece animal figurine set", "five-piece finger puppet set",
  "lidded pencil case", "award trophy", "desktop Christmas tree", "perpetual calendar cubes",
  "stacking rings", "bralette", "corset", "product bundle",
] as const;

if (ENGLISH_PRODUCTS.length !== ETSY_3D_PRODUCTS.length) {
  throw new Error("3D katalog ürünleriyle prompt adları eşleşmiyor");
}

const setCount = (name: string): number | null => {
  const match = name.match(/\((\d+)'l[üi]\)/);
  if (match) return Number(match[1]);
  const prefix = name.match(/(?:^|\s)(\d+)'l[üi](?:\s|$)/);
  return prefix ? Number(prefix[1]) : null;
};

/** Her ürün için ayrı konu, fiziksel biçim ve referansa bağlı SEO yönlendirmesi. */
export const ETSY_3D_PRODUCT_PROMPTS = Object.fromEntries(ETSY_3D_PRODUCTS.map((name, index) => {
  const english = ENGLISH_PRODUCTS[index];
  const count = setCount(name);
  const detail = [
    `${count ? `A physically printable set of ${count}` : "One physically printable"} ${english} in the approved product type, with the required functional openings or attachment points. Allow an original decorative silhouette, motif and geometry; the approved reference is not a template to copy.`,
    count ? `Show exactly ${count} coordinated pieces as one set.` : "Show the item as one coherent product.",
    ETSY_SIMPLE_MANUFACTURING_GUIDANCE,
    "Do not add logos, copyrighted characters, food-safety, medical, heat-resistance or load-bearing claims.",
  ].join(" ");
  return [name, {
    subject: `3D printed ${english}`,
    detail,
    seo: `${english}, 3d printed ${english}`,
  }];
})) as Record<(typeof ETSY_3D_PRODUCTS)[number], { subject: string; detail: string; seo: string }>;
