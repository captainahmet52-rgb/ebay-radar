import type { LandingPageContent } from "./types";

export const ETSY_LANDING: LandingPageContent = {
  key: "etsy",
  path: "/etsy-otomasyonu",
  navLabel: "Etsy Otomasyonu",
  accent: "#f97316",
  metaTitle: "Etsy Otomasyonu: Ürün Yükleme ve Sipariş | Lean Automation",
  metaDescription:
    "Etsy mağazan için otomasyon: fotoğraftan AI ile ürün metni ve görseller, ürün yükleme, sipariş takibi ve tedarikçi akışı. 7 gün ücretsiz dene.",
  h1: "Etsy otomasyonu: ürün yükleme ve siparişler tek panelde",
  lead:
    "EtsyBot, Etsy mağazanın tekrar eden işlerini hafifletir: fotoğraftan ürün metni ve görselleri hazırlar, ürünleri yükleme sırasına alır, siparişleri panelinde toplar ve sipariş gönderim akışını adım adım yönetir.",
  statusNote:
    "EtsyBot geliştirme aşamasındadır; panel ve eklenti akışları adım adım açılmaktadır. Güncel durum için canlı destekle iletişime geçebilirsin.",
  sections: [
    {
      heading: "Etsy'de zaman alan işler nerede birikiyor?",
      paragraphs: [
        "Etsy mağazası işletmenin en çok zaman alan kısmı genellikle ürünün kendisi değildir: başlık ve etiket yazmak, ürün fotoğraflarını sahnelemek, her ürünü tek tek yüklemek, gelen siparişleri not etmek ve gönderim için tedarikçiyle yazışmak günlerin büyük kısmını alır. EtsyBot, bu tekrar eden işleri tek panelde toplamak için tasarlandı.",
        "Birden fazla Etsy mağazan varsa her mağaza panelde ayrı bir depo olarak görünür; yükleme bekleyen ve yüklenmiş ürünleri, aylık siparişleri mağaza bazında izlersin.",
      ],
    },
    {
      heading: "Fotoğraftan ürün: tek fotoğrafla ilan hazırlığı",
      paragraphs: [
        "Fotoğraftan Ürün özelliğinde kendi ürününün bir fotoğrafını yükler, satış fiyatını girer ve hangi mağazaya yükleneceğini seçersin. Sistem fotoğrafa bakarak başlık, açıklama ve 13 etiket yazar; ardından ürünün ortam görsellerini (üç adet) üretir. Her şey hazır olduğunda ürün, orijinal fotoğraf ve üç ortam görseliyle birlikte yükleme sırasına girer. Fiyat, senin girdiğin fiyattır.",
        "Metin veya görsel üretilemezse ürün yarım halde sıraya girmez; hata olarak işaretlenir ve panelden yeniden deneyebilirsin. Böylece Etsy'ye eksik ilan gitmez.",
      ],
      bullets: [
        "Fotoğrafa bakarak yazılan başlık ve açıklama",
        "Etsy'nin izin verdiği sayıda etiket (13)",
        "Üç adet AI ortam görseli",
        "Hata olursa ilan sıraya girmez, yeniden denenir",
      ],
    },
    {
      heading: "Katalog: üretim kategorileri ve fiyat rehberi",
      paragraphs: [
        "Katalog sayfasında üretim hattı olan kategoriler listelenir; punch needle, tığ işi (crochet), 3D baskı ürünler, tişört tasarımları, cam saat ve metal duvar sanatı gibi. Her kategori altında alt ürün türleri bulunur. Mağazanı kurarken yalnızca üretim karşılığı olan kategorileri seçersin; böylece üretilemeyecek bir ürünü sıraya sokmazsın.",
        "Katalog fiyat bilgisi Etsy ücretini de hesaba katar; fiyatı belirlerken ürün maliyetini ve Etsy komisyonunu birlikte görürsün.",
      ],
    },
    {
      heading: "Ürün yükleme ve eklenti: sen kapatsan da çalışsın",
      paragraphs: [
        "Ürünler, mağazanın girişli olduğu bir Chrome tarayıcısında çalışan eklenti ile Etsy'ye yüklenir. Eklenti, yükleme sırasındaki ürünleri alır ve yükler; yaklaşık 10 dakikada bir de siparişleri panele gönderir. Eklentiyi bilgisayarın kapalıyken de çalışsın istersen bir sanal sunucuya (VDS) kurabilirsin; panelde adım adım bir VDS rehberi bulunur.",
        "Her Etsy mağazası için ayrı bir Chrome profili kullanılır ve eklenti, mağazaya ait client ID ve panelden aldığın eklenti anahtarıyla eşleşir. Eklentinin bağlı olup olmadığı sipariş sayfasında görünür.",
      ],
    },
    {
      heading: "Sipariş takibi ve tedarikçi akışı",
      paragraphs: [
        "Etsy siparişleri eklenti aracılığıyla panele düşer: alıcı, ürün, tutar, ülke ve şehir bilgileri tek yerde görünür. Adres bilgisi eksik olan siparişler işaretlenir, böylece göndermeden önce neyin eksik olduğunu bilirsin.",
        "Ürünü bir üretim tedarikçisine yaptırıyorsan sipariş ekranından iki adımlı bir gönderim akışı başlatabilirsin: önce kargo etiketi, ardından tedarikçiye iş. Kişiselleştirme notu ve ek görseller de eklenebilir. Tedarikçi ücreti ve kargo, panel bakiyenden ödenir; etiket, takip numarası ve tedarikçideki durum (üretimde, kargolandı) panelden izlenir.",
      ],
    },
    {
      heading: "Eğitim videoları",
      paragraphs: [
        "Etsy mağazanı kurmaktan sipariş göndermeye kadar her adım için panelde eğitim videoları bulunur. İlk kez Etsy açıyorsan ya da ekibine yeni bir kişi katıyorsan videolar süreci hızlıca öğretir.",
      ],
    },
    {
      heading: "Başlamadan önce bilmen gerekenler",
      paragraphs: [
        "Etsy, satılan ürünlerin el yapımı, tasarım, derleme veya vintage gibi belirli kriterlere uymasını bekler; üretim ortağıyla çalışıyorsan bunu mağaza sayfanda açıkça belirtmen gerekir. Etsy'nin politikaları ve otomasyon araçlarına bakışı zaman içinde değişebileceği için başlamadan önce Etsy'nin resmi satıcı politikalarını okumanı öneririz. Bir araç bu sorumluluğu ortadan kaldırmaz; yalnızca iş yükünü azaltır. Satış sonucu vaat edilmez.",
        "Her mağaza için 7 gün boyunca 50 ürüne kadar ücretsiz deneyebilirsin; deneme için kredi kartı gerekmez. EtsyBot'un hesabında hangi özelliklerin açık olduğunu canlı destekten öğrenebilirsin.",
      ],
    },
  ],
  faq: [
    {
      q: "EtsyBot ne yapar?",
      a: "Fotoğraftan ürün metni ve görselleri hazırlar, ürünleri Etsy yükleme sırasına alır, siparişleri panelde toplar ve tedarikçiye gönderim akışını yönetmene yardım eder.",
    },
    {
      q: "EtsyBot şu an kullanılabilir mi?",
      a: "EtsyBot geliştirme aşamasındadır; panel ve eklenti akışları adım adım açılmaktadır. Hangi özelliklerin hesabında açık olduğunu canlı destekten öğrenebilirsin. eBay motoru ise tam aktiftir.",
    },
    {
      q: "Fotoğraftan Ürün nasıl çalışır?",
      a: "Ürün fotoğrafını ve fiyatı girersin; sistem fotoğrafa bakarak başlık, açıklama ve 13 etiket yazar, üç ortam görseli üretir ve ürünü yükleme sırasına alır.",
    },
    {
      q: "Eklenti neden gerekiyor, nerede çalışıyor?",
      a: "Ürün yükleme ve sipariş okuma, mağazanın girişli olduğu bir Chrome tarayıcısında çalışan eklentiyle yapılır. Bilgisayarın kapalıyken de çalışması için eklentiyi bir sanal sunucuya (VDS) kurabilirsin.",
    },
    {
      q: "Birden fazla Etsy mağazası bağlayabilir miyim?",
      a: "Evet. Her mağaza panelde ayrı bir depo olarak görünür ve her mağaza için ayrı bir Chrome profili kullanılır.",
    },
    {
      q: "Etsy kurallarına uymak benim sorumluluğum mu?",
      a: "Evet. Etsy'de neyin satılabileceği ve üretim ortaklarının nasıl belirtileceği Etsy'nin politikalarına bağlıdır; mağaza sahibi olarak bunlardan sen sorumlusun. Başlamadan önce Etsy'nin resmi satıcı politikalarını okumanı öneririz.",
    },
  ],
  relatedPosts: ["etsyde-satisa-baslamak", "etsy-print-on-demand"],
};
