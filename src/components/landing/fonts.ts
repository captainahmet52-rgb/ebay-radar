import { Bricolage_Grotesque, Figtree } from "next/font/google";

// Yalnız ana sayfa bu dosyayı içe aktarır: fontlar uygulamanın geri kalanına yüklenmez.
// next/font otomatik fallback metriği üretir, bu yüzden yazı tipi yüklenince düzen kaymaz.
export const bricolage = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  axes: ["opsz"],
  variable: "--font-bricolage",
  display: "swap",
});

export const figtree = Figtree({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-figtree",
  display: "swap",
});
