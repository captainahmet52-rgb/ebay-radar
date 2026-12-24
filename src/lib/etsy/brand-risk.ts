// AliExpress başlığında marka / telif riski uyarısı. Engel değil, yalnız uyarı.
import { checkVeroRisk, type VeroBrand } from "@/lib/ebay/vero";
import { plainTitle } from "@/lib/etsy/match-rank";

// Satıcılar "L-Little", "C&Chance", "Gojo-SSatoru" yazıp markayı saklıyor.
const HIDDEN_NAME = [/(^|[^A-Za-z])([A-Z])[-&]\2[A-Za-z]/, /-([A-Z])\1[a-z]/];
const THEME_WORDS = /\b(anime|cizgi film|karikatur|cartoon|film|movie|oyunu|oyuncu|game|gaming|sarkici|singer|futbolcu)\b/;

const POP_BRANDS: VeroBrand[] = [
  "Grand Theft Auto", "GTA", "Jujutsu Kaisen", "Dr Seuss", "Octonauts", "Descendants", "Forsaken", "Naruto",
  "Dragon Ball", "Demon Slayer", "Super Mario", "Mickey", "Minnie", "Spiderman", "Spider Man", "Batman",
  "Superman", "Avengers", "Five Nights at Freddy", "FNAF", "Among Us", "Lilo", "Taylor Swift", "BTS",
  "Blackpink", "Messi", "Ronaldo", "Labubu", "Kuromi", "My Melody", "Cinnamoroll", "Snoopy",
  "Winnie the Pooh", "Cocomelon", "Totoro", "Ghibli", "Kirby", "Zelda", "Genshin", "Grinch",
  "Harley Davidson", "Little Nightmares", "Project Hail Mary",
].map((name) => ({ name, titleMatch: true }));

export function brandRisk(title: string, brands: VeroBrand[]): string | null {
  if (HIDDEN_NAME.some((pattern) => pattern.test(title))) return "Gizlenmiş marka adı olabilir";
  const check = checkVeroRisk({ brand: null, title: title.replace(/ı/g, "i") }, [...brands, ...POP_BRANDS]);
  if (check.blocked) return `Marka riski: ${check.matched}`;
  const plain = plainTitle(title);
  const partyGame = /\boyun\b/.test(plain) && /\bparti/.test(plain);
  if (THEME_WORDS.test(plain) || partyGame) return "Film, oyun veya ünlü teması olabilir";
  return null;
}
