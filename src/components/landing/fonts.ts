import { Bricolage_Grotesque } from "next/font/google";
import localFont from "next/font/local";

// Yalnız ana sayfa bu dosyayı içe aktarır: fontlar uygulamanın geri kalanına yüklenmez.
// next/font otomatik fallback metriği üretir, bu yüzden yazı tipi yüklenince düzen kaymaz.
export const bricolage = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  axes: ["opsz"],
  variable: "--font-bricolage",
  display: "swap",
});

// Figtree projede durur: Google ara sıra uzantısız dosya adresi döndürüyor ve derleme çöküyordu.
export const figtree = localFont({
  src: "../../fonts/figtree-latin.woff2",
  weight: "400 600",
  variable: "--font-figtree",
  display: "swap",
});
