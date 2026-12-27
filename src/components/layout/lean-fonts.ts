import { Bricolage_Grotesque } from "next/font/google";
import localFont from "next/font/local";

// Panel yazı tipleri (onaylı tasarım): başlıklar Bricolage Grotesque, gövde Figtree.
// Yalnız panel kabuğu bu dosyayı içe aktarır; pazarlama sayfalarına yüklenmez.
const display = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  axes: ["opsz"],
  variable: "--font-lean-display",
  display: "swap",
});

// Figtree projede durur: Google ara sıra uzantısız dosya adresi döndürüyor ve derleme çöküyordu.
const body = localFont({
  src: "../../fonts/figtree-latin.woff2",
  weight: "400 700",
  variable: "--font-lean-body",
  display: "swap",
});

export const leanFontClass = `${display.variable} ${body.variable}`;
