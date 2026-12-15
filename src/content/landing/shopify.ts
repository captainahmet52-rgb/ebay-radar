import type { LandingPageContent } from "./types";

export const SHOPIFY_LANDING: LandingPageContent = {
  key: "shopify",
  path: "/shopify-otomasyonu",
  navLabel: "Shopify Otomasyonu",
  accent: "#96bf48",
  metaTitle: "Shopify Dropshipping Otomasyonu | Lean Automation",
  metaDescription:
    "Shopify mağazan için otomasyon: AI ürün metni ve görselleri, otomatik ürün akışı, sipariş ve stok takibi, Meta reklam yönetimi. 7 gün ücretsiz dene.",
  h1: "Shopify dropshipping otomasyonu: ürün, sipariş ve reklam",
  lead:
    "ShopifyBot, Shopify mağazanı ortak ürün deposuna bağlar: ürünleri AI metin ve görselle yükler, fiyatı reklam maliyetini hesaba katarak belirler, siparişleri ve stok sorunlarını takip eder, Meta reklamlarının performansını izler.",
  statusNote:
    "ShopifyBot motoru hazırdır; resmi API onayları tamamlandıkça mağazalara açılır. Güncel durum için canlı destekle iletişime geçebilirsin.",
  sections: [
    {
      heading: "Shopify dropshipping'de iş yükü nerede?",
      paragraphs: [
        "Shopify'da kendi mağazanı kurmak sana marka ve fiyat özgürlüğü verir; karşılığında mağazanın her parçasını sen yönetirsin. Ürün bulmak, kâr hesaplamak, her ürün için metin ve görsel hazırlamak, politikaları yazmak, siparişleri tedarikçiye iletmek, stok bitince müşteriyi bilgilendirmek ve reklam yönetmek, tek kişilik bir işletmenin kaldıramayacağı kadar çok iştir.",
        "ShopifyBot bu işleri tek bir akışa toplar. Mağazanı Shopify'ın resmi OAuth bağlantısıyla bağlarsın; sistem yalnızca çalışması için gereken ürün, stok ve sipariş izinlerini ister.",
      ],
    },
    {
      heading: "Ortak depo ve \"Neden bu ürün?\" kartı",
      paragraphs: [
        "Radar, AliExpress'te puanı, satış adedi ve talep sinyali olan ürünleri tarar ve ortak depoya yazar. Depodaki her ürünün yanında, neden seçildiğini gösteren bir kart bulunur: talep kanıtı (ürünün hangi kaynakta, ne kadar süredir görüldüğü), tedarik güveni (satış adedi ve puan) ve kâr dökümü (satış fiyatından ürün, kargo, ödeme komisyonu ve reklam maliyeti düşüldükten sonra kalan net kâr).",
        "Böylece ürüne \"his\"le değil, görünür bir gerekçeyle karar verirsin.",
      ],
    },
    {
      heading: "Reklam maliyetini hesaba katan fiyatlandırma",
      paragraphs: [
        "Shopify mağazasında pazar yeri komisyonu yoktur ama satışlar çoğunlukla reklamla gelir. Bu yüzden ShopifyBot fiyatı hesaplarken ürün maliyeti ve kargonun yanında ödeme işlem ücretini ve satış başına tahmini reklam maliyetini de düşer; geriye hedef net kârı bırakacak fiyatı bulur. Ürünün yeterli gerçek verisi varsa reklam maliyeti, Meta harcamasının Shopify satış adedine bölünmesiyle bulunan gerçek değerden alınır; yoksa tahmini bir oran kullanılır.",
      ],
    },
    {
      heading: "Otomatik ürün akışı",
      paragraphs: [
        "Otomatik ürün akışını açtığında sistem, belirlediğin kurallara uyan depo ürünlerini her gün mağazana ekler. Günlük ürün limiti, minimum sipariş sayısı, minimum puan ve azami ürün maliyeti gibi sınırları sen belirlersin; ayarlar belirli üst ve alt sınırlar içinde tutulur.",
        "AliExpress başlıklarını olduğu gibi yayınlamak mağazanın güvenini zedeler. ShopifyBot her ürün için temiz bir başlık, açıklama, madde madde özellikler, SEO başlığı ve açıklaması ile etiketler yazar; metin ürünün gerçek verisine dayanır ve olmayan özellik, sağlık iddiası, garanti ve kargo süresi vaadi içermeyecek şekilde kısıtlanır. Ürün görselleri AI ile hazırlanır ve ürün satış kanallarında yayınlanır.",
      ],
      bullets: [
        "Günlük limit, minimum puan ve sipariş filtreleri",
        "AI ile başlık, açıklama, SEO alanları ve etiketler",
        "AI görseller ve satış kanalına yayın",
        "Ürün metni ortak depoda saklanır; aynı ürünü yükleyenler hazır metni kullanır",
      ],
    },
    {
      heading: "Mağaza kurulumu: politikalar ve sayfalar",
      paragraphs: [
        "Yeni bir Shopify mağazasında iade, kargo ve iletişim politikaları ile Hakkımızda, SSS ve İletişim sayfaları hazırlamak zaman alır. ShopifyBot bu içeriği sana verdiğin gerçek bilgilerle (işlem süresi, tahmini teslimat süresi, iade süresi, destek e-postası) doldurur. Politikalar hukuki metinde uydurma riski almamak için şablondan üretilir; yalnızca Hakkımızda metni AI ile yazılır. Müşteriler ABD'li olduğu için metinler İngilizcedir.",
      ],
    },
    {
      heading: "Siparişler, stok sorunları ve müşteri korunması",
      subsections: [
        {
          heading: "Sipariş takibi",
          body: "Sipariş özeti panele çekilir. Müşteri kişisel verileri (adres, e-posta) veritabanına yazılmaz; yalnızca sipariş anında tedarikçiye iletilmek üzere okunur.",
        },
        {
          heading: "İsteğe bağlı otomatik sipariş",
          body: "Otomatik sipariş yalnızca sen mağaza ayarından açarsan çalışır. Tedarikçi siparişinin tutarı, panel bakiyenden düşülür; açmadıkça hiçbir sipariş senin adına verilmez.",
        },
        {
          heading: "Stok sorunu koruması",
          body: "Sipariş geldiği anda tedarikçide ürün yoksa para müşteriden çekilmiş ama ürün gönderilemiyor demektir; bu durum chargeback ve hesap kısıtlamasına dönüşebilir. Sistem bu durumu işaretler ve sana müşteriyle iletişime geçme, çözüldü olarak kapatma veya iade etme seçenekleri sunar. 48 saat içinde seçim yapılmazsa sipariş iptal edilip otomatik iade edilir; stok bu sürede geri gelirse sorun kendiliğinden kapanır.",
        },
        {
          heading: "Stoksuz ürüne reklam harcama",
          body: "Ürün stok yüzünden duraklatıldığında, o ürünün Meta reklamları da durdurulur; ürün geri gelince yalnızca sistemin durdurduğu kampanyalar yeniden açılır.",
        },
      ],
    },
    {
      heading: "Meta reklamları, rakip reklam analizi ve videolar",
      paragraphs: [
        "Meta Reklamları bölümünde AI, ürünü depo verisinden tanıyıp hedef kitleyi ve satış açısını çıkarır, ardından reklam metni, başlık ve kitle önerisi içeren bir kampanya taslağı hazırlar. Kampanyalar her zaman duraklatılmış oluşturulur; harcama yalnızca senin bilinçli olarak \"Aktif Et\" demenle başlar.",
        "Performans değerlendirmesi başabaş maliyetine göre yapılır: satış başına reklam maliyeti satış başına kalan kârı aşıyorsa kampanya zarar yazıyor demektir. Sistem siparişsiz harcama yapan veya başabaşı geçen kampanyaları durdurur; iyi giden kampanyalarda bütçe artırımını yalnızca önerir, kararı sana bırakır.",
        "Rakip Reklamlar bölümü, bir arama terimi için Meta'nın reklam kütüphanesindeki reklamları analiz edip sıralar ve özetler. Videolar bölümü ise ürün için AI reklam videosu ve UGC tarzı video üretir. Rakip analizi ve video üretimi kredi cüzdanından ödenen ücretli özelliklerdir; teknik bir hata olursa kredi iade edilir.",
      ],
    },
    {
      heading: "Başlamadan önce bilmen gerekenler",
      paragraphs: [
        "Dropshipping'de müşteriye karşı sorumlu olan sensin: ürün teslimatı, iade ve müşteri iletişimi senin işindir. Bir otomasyon aracı bu sorumluluğu ortadan kaldırmaz; yalnızca iş yükünü azaltır. Reklam platformlarının ve ödeme sağlayıcının kuralları zaman içinde değişebilir; başlamadan önce Shopify ve Meta'nın resmi politikalarını okumanı öneririz. Satış ve reklam sonucu vaat edilmez.",
        "Her mağaza için 7 gün boyunca 50 ürüne kadar ücretsiz deneyebilirsin; deneme için kredi kartı gerekmez. ShopifyBot'un hesabına açılma durumu için canlı destek sana yardımcı olur.",
      ],
    },
  ],
  faq: [
    {
      q: "ShopifyBot ne yapar?",
      a: "Shopify mağazanı ortak ürün deposuna bağlar; ürünleri AI metin ve görselle yükler, fiyatı reklam maliyetini hesaba katarak belirler, siparişleri ve stok sorunlarını takip eder, Meta reklamlarını izler.",
    },
    {
      q: "ShopifyBot şu an kullanılabilir mi?",
      a: "Motor hazırdır; resmi API onayları tamamlandıkça mağazalara açılır. Güncel durum için canlı destek ekibine yazabilirsin. eBay motoru ise tam aktiftir.",
    },
    {
      q: "Mağaza bağlamak güvenli mi?",
      a: "Bağlantı Shopify'ın resmi OAuth akışıyla yapılır ve yalnızca çalışmak için gereken ürün, stok ve sipariş izinleri istenir. Müşteri adres ve e-posta bilgileri veritabanımıza yazılmaz.",
    },
    {
      q: "Reklamlar kendiliğinden para harcar mı?",
      a: "Hayır. Meta kampanyaları her zaman duraklatılmış oluşturulur; harcama yalnızca sen panelden bilinçli olarak aktif edince başlar. Sistem otomatik olarak yalnızca durdurma işlemi yapar, bütçe artırımı sadece önerilir.",
    },
    {
      q: "Stok bittiğinde ne olur?",
      a: "Ürün duraklatılır ve vitrinden kalkar. Sipariş geldikten sonra stok bitmişse sistem sorunu işaretler; 48 saat içinde çözülmezse siparişi iptal edip müşteriye otomatik iade eder.",
    },
    {
      q: "Ücretsiz deneme var mı?",
      a: "Evet. Mağazanı bağladığında 7 gün boyunca 50 ürüne kadar ücretsiz kullanabilirsin; deneme için kredi kartı gerekmez.",
    },
  ],
  relatedPosts: ["turkiyeden-shopify-dropshipping", "ebay-dropshipping-nasil-yapilir"],
};
