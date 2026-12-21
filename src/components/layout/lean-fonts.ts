import { Bricolage_Grotesque, Figtree } from "next/font/google";

// Panel yazı tipleri (onaylı tasarım): başlıklar Bricolage Grotesque, gövde Figtree.
// Yalnız panel kabuğu bu dosyayı içe aktarır; pazarlama sayfalarına yüklenmez.
const display = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  axes: ["opsz"],
  variable: "--font-lean-display",
  display: "swap",
});

const body = Figtree({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-lean-body",
  display: "swap",
});

export const leanFontClass = `${display.variable} ${body.variable}`;
