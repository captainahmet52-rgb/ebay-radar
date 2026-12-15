/**
 * /ebay-kar-hesaplama sayfasının metni — saf veri (JSX yok), vitest ile doğrulanır.
 * Rakam/komisyon iddiası yok: oranlar kategoriye ve döneme göre değişir, okuyucu kendi eBay hesabından kontrol eder.
 */
import type { LandingFaqItem, LandingSection } from "@/content/landing/types";

export const EBAY_PROFIT_PATH = "/ebay-kar-hesaplama";

export interface EbayProfitPageContent {
  path: string;
  navLabel: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  lead: string;
  sections: LandingSection[];
  faq: LandingFaqItem[];
  guideSlugs: string[];
}

export const EBAY_PROFIT_PAGE: EbayProfitPageContent = {
  path: EBAY_PROFIT_PATH,
  navLabel: "eBay Kâr Hesaplama",
  /** <title> — marka dahil en fazla 60 karakter */
  metaTitle: "eBay Kâr Hesaplama Aracı | Lean Automation",
  /** meta description — en fazla 155 karakter */
  metaDescription:
    "Ücretsiz eBay kâr hesaplama aracı: maliyet, satış fiyatı ve komisyon oranını gir; net kârı, kâr marjını ve başabaş fiyatı anında gör. Kayıt gerekmez.",
  h1: "eBay kâr hesaplama aracı",
  lead:
    "Ürün maliyetini, eBay satış fiyatını ve komisyon oranını gir; eBay ücretini, net kârını, kâr marjını ve zarar etmemek için gereken en düşük satış fiyatını (başabaş fiyat) hemen gör. Kayıt gerekmez, girdiğin değerler cihazından çıkmaz.",
  sections: [
    {
      heading: "Hesap nasıl yapılıyor?",
      paragraphs: [
        "Araç, eBay satışında kâr hesabının üç temel adımını uygular. Önce eBay ücretini bulur: satış fiyatı ile komisyon oranını çarpar, varsa sipariş başına sabit ücreti ekler. Sonra net kârı bulur: satış fiyatından ürün maliyetini, kargo maliyetini ve eBay ücretini düşer. Son olarak kâr marjını hesaplar: net kârı satış fiyatına böler.",
        "Başabaş fiyat, kârın tam sıfır olduğu satış fiyatıdır. Ürün maliyeti, kargo ve sabit ücretin toplamı, komisyon oranı düşüldükten sonra kalan paya bölünerek bulunur. Bu fiyatın altında sattığında zarar edersin; üstünde sattığın her kuruş kâra döner. Ürünü bu fiyata yakın satmak mantıklı değildir; başabaş fiyat bir alt sınırdır, hedef değil.",
      ],
    },
    {
      heading: "Komisyon oranını nereden bulursun?",
      paragraphs: [
        "eBay'in satış komisyonu kategoriye göre değişir ve zaman içinde güncellenebilir. Araç varsayılan olarak Lean Automation'ın fiyat motorunun kullandığı oranı doldurur, ama bu senin kategorin için doğru olmayabilir. Kendi satış kategorinin güncel oranını eBay'in ücretler sayfasından ve satıcı hesabındaki ücret bilgilerinden kontrol edip alana yaz.",
        "Sipariş başına sabit ücret de eBay sitesine, kategoriye ve satış tutarına göre farklılaşabilir; bunun için de resmi ücret sayfasına bak. Bilmiyorsan boş bırak ya da sıfır yaz, ama bu durumda sonucun biraz iyimser çıkacağını unutma.",
      ],
    },
    {
      heading: "Hesaba dahil olmayanlar",
      paragraphs: [
        "Bu araç bilerek basit tutulmuştur ve gerçek kârını etkileyebilecek bazı kalemleri içermez. Karar vermeden önce şunları ayrıca düşünmelisin:",
      ],
      bullets: [
        "Vergiler: satışının Türkiye'deki ve hedef ülkedeki vergi yükümlülükleri.",
        "İadeler ve iptaller: iade edilen siparişin kargosu, komisyonu ve ürün kaybı.",
        "Para birimi dönüşümü: ödeme alırken ve masraf öderken oluşan kur farkı ve dönüşüm ücretleri.",
        "Reklam ve tanıtım: eBay'de ilanını öne çıkarmak için yapılan harcamalar.",
        "Ödeme ve banka masrafları: paranın sana ulaşırken kesilen ücretler.",
        "Zaman ve işçilik: ilan hazırlamak, müşteriyle yazışmak ve sorunları çözmek için harcadığın emek.",
      ],
    },
  ],
  faq: [
    {
      q: "Kâr marjı nasıl hesaplanır?",
      a: "Net kâr, satış fiyatına bölünür ve yüzdeye çevrilir. Net kâr; satış fiyatından ürün maliyeti, kargo ve eBay ücreti düşülerek bulunur. Marj, satış fiyatı üzerinden hesaplandığı için maliyet üzerinden hesaplanan kâr oranından (mark-up) farklıdır.",
    },
    {
      q: "Başabaş fiyat ne demek?",
      a: "Net kârın tam sıfır olduğu satış fiyatıdır. Bu fiyatın altında sattığında zarar edersin. Ürün maliyeti, kargo ve sabit ücretin toplamı, komisyon oranı düşüldükten sonra kalan paya bölünerek bulunur.",
    },
    {
      q: "eBay komisyon oranı herkes için aynı mı?",
      a: "Hayır. Komisyon oranı kategoriye göre değişir ve eBay zaman içinde değiştirebilir. Güncel oranı eBay'in resmi ücret sayfasından ve kendi satıcı hesabından kontrol etmelisin. Araç yalnızca senin girdiğin oranla hesap yapar.",
    },
    {
      q: "Sonuç gerçek kârımı tam yansıtır mı?",
      a: "Hayır, bir tahmindir. Vergi, iade, para birimi dönüşümü ve reklam gibi kalemler hesaba dahil değildir. Sonucu karar vermek için bir başlangıç noktası olarak kullan; gerçek kârını siparişler tamamlandıkça kendi kayıtlarınla doğrula.",
    },
    {
      q: "Girdiğim değerler kaydediliyor mu?",
      a: "Hayır. Hesap tarayıcında yapılır; girdiğin rakamlar sunucuya gönderilmez ve saklanmaz.",
    },
  ],
  /** İlgili rehberler (blog slug'ları) */
  guideSlugs: ["ebayde-satan-urun-bulma", "ebay-dropshipping-nasil-yapilir"],
};
