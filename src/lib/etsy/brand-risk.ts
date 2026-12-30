// AliExpress / 1688 başlığında marka / telif riski uyarısı. Engel değil, yalnız uyarı.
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
  "Lord of the Rings", "LOTR", "Fourth Wing",
].map((name) => ({ name, titleMatch: true }));

// 1688 başlıkları Çince ve boşluksuz; kelime sınırı yerine düz alt metin aranır.
const CHINESE_BRANDS = [
  "迪士尼", "米奇", "米妮", "漫威", "三丽鸥", "凯蒂猫", "库洛米", "美乐蒂", "玉桂狗", "宝可梦", "皮卡丘",
  "哈利波特", "史迪奇", "冰雪奇缘", "泡泡玛特", "拉布布", "乐高", "耐克", "阿迪达斯", "香奈儿", "古驰",
  "路易威登", "迪奥", "爱马仕", "芭比", "小猪佩奇", "汪汪队", "龙猫", "蜡笔小新", "哆啦A梦", "海贼王",
  "火影", "鬼灭", "蜘蛛侠", "星球大战", "任天堂", "马里奥", "可口可乐", "星巴克", "吉卜力", "史努比",
  "小熊维尼", "原神",
];
const CHINESE_THEMES = /动漫|卡通|游戏周边|明星同款|二次元/;
const THEME_MESSAGE = "Film, oyun veya ünlü teması olabilir";

export function brandRisk(title: string, brands: VeroBrand[]): string | null {
  if (HIDDEN_NAME.some((pattern) => pattern.test(title))) return "Gizlenmiş marka adı olabilir";
  const check = checkVeroRisk({ brand: null, title: title.replace(/ı/g, "i") }, [...brands, ...POP_BRANDS]);
  if (check.blocked) return `Marka riski: ${check.matched}`;
  const chinese = CHINESE_BRANDS.find((name) => title.includes(name));
  if (chinese) return `Marka riski: ${chinese}`;
  const plain = plainTitle(title);
  const partyGame = /\boyun\b/.test(plain) && /\bparti/.test(plain);
  if (THEME_WORDS.test(plain) || partyGame || CHINESE_THEMES.test(title)) return THEME_MESSAGE;
  return null;
}
