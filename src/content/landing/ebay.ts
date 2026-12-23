import type { LandingPageContent } from "./types";

export const EBAY_LANDING: LandingPageContent = {
  key: "ebay",
  path: "/ebay-dropshipping-otomasyonu",
  navLabel: "eBay Otomasyonu",
  accent: "#3b82f6",
  metaTitle: "eBay Dropshipping Otomasyonu | Lean Automation",
  metaDescription:
    "Amazon'dan eBay'e dropshipping'i otomatikleştir: AI ile listeleme, akıllı fiyat, stok takibi ve sipariş doğrulama. 7 gün ücretsiz dene.",
  h1: "eBay dropshipping otomasyonu: listele, fiyatla, takip et",
  lead:
    "Lean Automation, Amazon'daki ürünleri eBay mağazana otomatik listeler; fiyat ve stok değişimini sürekli izler, sipariş geldiğinde ürünü canlı doğrular. Ürün araştırmasından takip koduna kadar tekrar eden işi sisteme bırakır, kararları sana bırakır.",
  statusNote:
    "eBay otomasyonu (eBayBot) tam aktiftir; mağazanı bağlayıp hemen başlayabilirsin.",
  sections: [
    {
      heading: "Amazon'dan eBay'e dropshipping nasıl otomatikleşir?",
      paragraphs: [
        "Amazon'dan eBay'e dropshipping'in zor tarafı satış yapmak değil, satıştan önce ve sonra gelen sayısız küçük iştir: ürün bulmak, kâr hesaplamak, ilan metni yazmak, görsel hazırlamak, fiyat ve stok değişimini izlemek, siparişte ürünün hâlâ satın alınabilir olduğunu kontrol etmek. Lean Automation bu zinciri tek bir akışa bağlar.",
        "Akış dört adımdır. Mağazanı eBay'in resmi OAuth sistemiyle bağlarsın; şifreni bizimle paylaşmazsın, yetkiyi doğrudan eBay'e verirsin. Ardından ürünleri depona eklersin: toplu ASIN yükleme, Chrome eklentisiyle Amazon'da gezerken ASIN toplama veya eBay'de zaten yayında olan ilanlarını içe aktarma seçeneklerinden birini kullanırsın. Sistem kârlı fiyatı hesaplayıp ürünleri listeler. Yayına çıkan her ilan için fiyat ve stok sürekli izlenir.",
      ],
    },
    {
      heading: "Otomatik listeleme: AI başlık, açıklama ve görsel",
      paragraphs: [
        "Amazon'daki başlık, açıklama ve görseller eBay'e olduğu gibi gitmez. Sistem her ürün için eBay'e uygun bir başlık, HTML açıklama ve ürün özellikleri (item specifics) üretir; ürüne ait üç AI görsel hazırlar. Metin ya da görsel üretilemezse ilan yüklenmez, beklemeye alınır ve sonra yeniden denenir; yarım ilan yayına çıkmaz.",
        "İlan içeriği hazırlanırken rakip ilanlardan edinilen ipuçları (kategori, ürün tanımlayıcıları) da kullanılır. Renk ve beden gibi seçenekleri olan ürünleri tek bir eBay ilanı altında varyasyonlu olarak yayınlayabilirsin; her seçeneğin fiyat ve stoğu ayrı takip edilir.",
      ],
      bullets: [
        "AI ile eBay'e uygun başlık, açıklama ve ürün özellikleri",
        "Her ürün için AI ile hazırlanan görseller",
        "Varyasyonlu ilan desteği (renk, beden, stil)",
        "Riskli markalı ürünlerin ilanı yayına çıkmadan engellenir",
      ],
    },
    {
      heading: "Akıllı fiyatlandırma: kârı maliyetten geriye doğru hesapla",
      paragraphs: [
        "Dropshipping'de en sık yapılan hata, fiyatı tahminle belirlemektir. Lean Automation'ın repricer'ı fiyatı geriye doğru hesaplar: Amazon maliyeti, eBay'in kategoriye göre değişen satış komisyonu, sipariş başına sabit ücret ve hedef net kârın hepsi formüle girer. Pazara göre değişen kalemler de hesaba katılır: eBay UK ve Almanya'da ücretlere binen KDV, Birleşik Krallık'taki düzenleme ücreti, uluslararası işlem ve kur çevrim ücretleri.",
        "Kaynak fiyat değiştiğinde eBay fiyatı iki yönde de güncellenir: maliyet artarsa fiyat yükselir, düşerse fiyat da inebilir. Belirlediğin taban fiyatın altına inilmez; hesaplanan fiyat tabanın altında kalıyorsa ürün listelenmez. Kaynak fiyat tek taramada aşırı sıçrarsa (yüzde 50'den fazla artış) sistem güncelleme yapmak yerine ilanı kısa süre duraklatır, yeni fiyat bir sonraki taramada doğrulanırsa ilanı yeni fiyatla geri açar.",
      ],
    },
    {
      heading: "Stok ve fiyat takibi: elinde olmayan ürünü satma",
      paragraphs: [
        "Ürünler risk grubuna göre kademeli taranır. Az stoklu veya çok satan ürünler yaklaşık 15 dakikada bir, normal ürünler saatlik, hareketsiz ürünler günde birkaç kez kontrol edilir. Böylece güncellik ile tarama maliyeti dengelenir.",
        "Amazon stoğu azaldığında eBay'deki adet düşürülür; ürün tükendiğinde ilan silinmez, duraklatılır. Stok geri geldiğinde fiyat yeniden hesaplanır ve ilan otomatik olarak yeniden açılır. İlan ve verileri hesabında korunur.",
      ],
    },
    {
      heading: "Sipariş geldiğinde canlı doğrulama",
      paragraphs: [
        "Sistemin en kritik korumalarından biri sipariş anı doğrulamasıdır. eBay'den sipariş geldiğinde, işlem yapılmadan önce ürünün Amazon'daki güncel stok ve fiyatı bir kez daha canlı çekilir. Her şey yolundaysa sipariş devam eder; ürün tükenmişse veya fiyat satışı zarara çevirecek kadar sıçramışsa sipariş iptal akışına girer. Amaç, zararına satışı daha oluşmadan engellemektir.",
        "Sipariş sonrasında takip numarası eBay siparişine yüklenir; kargo durumunu panelden izlersin.",
      ],
    },
    {
      heading: "Ürün Deposu: bir kez ayarla, her gün kendiliğinden listelensin",
      paragraphs: [
        "Ürün Deposu ekranında mağazan için kuralları belirlersin: hedef kâr marjı, minimum ve maksimum fiyat, günlük yükleme limiti, yorum sayısı, puan ve teslimat filtreleri. Mağaza profilinde en çok beş kategori ve bir fiyat bandı seçebilir, öncelik vermek istediğin bir tema belirleyebilirsin. İlanların doğrudan yayına çıkmasını istemezsen onay modunu açıp her ilanı kendin onaylarsın.",
        "Günlük limit ve kurallar, mağazanı yeni başlayan bir hesabın kaldıramayacağı hızda şişirmemek için vardır. Yüklemeyi dilediğin an durdurabilir veya devam ettirebilirsin.",
      ],
    },
    {
      heading: "Hesabını korumaya yardım eden araçlar",
      paragraphs: [
        "eBay'de uzun vadeli başarı, hesabın sağlığına bağlıdır. Lean Automation bu yüzden yalnızca yükleme yapan değil, hesabı koruyan araçlar da sunar.",
      ],
      subsections: [
        {
          heading: "Hesap Kalkanı",
          body: "Satıcı standartlarına yaklaşıldığında yüklemeyi yavaşlatır veya durdurur; hesap kısıtlanmadan önce önlem alınmasına yardım eder.",
        },
        {
          heading: "İlan Doktoru",
          body: "Satmayan ilanı hemen kapatmak yerine önce eBay'in gösterim ve tıklama verisine bakarak teşhis koyar; başlığı yeniler, fiyata ince dokunuş yapar. İyileşmeyen ilan rotasyona girer.",
        },
        {
          heading: "Talepler ve mesajlar",
          body: "Açık iade ve ürün gelmedi taleplerini cevap süresiyle birlikte listeler. Alıcı mesajlarını sınıflandırır; basit ürün ve kargo sorularına yanıt verir, iade ve şikâyet gibi hassas konuları sana bırakır.",
        },
        {
          heading: "Marka riski kontrolü",
          body: "Marka sahiplerinin şikâyet ettiği bilinen markalar, ilan yayına çıkmadan önce kontrol edilir. Bu bir risk filtresidir, hukuki garanti değildir.",
        },
      ],
    },
    {
      heading: "Çoklu pazar: ABD, İngiltere, Almanya, Avustralya",
      paragraphs: [
        "Her eBay pazarının ücret yapısı farklıdır; KDV, düzenleme ücreti ve para birimi pazardan pazara değişir. Sistem her mağazayı kendi pazarına göre fiyatlar. Mağazanı bağladığında her pazarda standart kargo, ödeme ve iade politikaları otomatik kurulur, böylece ilk ilanını açmadan önce politika ayarlarıyla uğraşmazsın.",
      ],
    },
    {
      heading: "Başlamadan önce bilmen gerekenler",
      paragraphs: [
        "Dropshipping'de satıcı olarak sipariş, teslimat, iade ve müşteri iletişiminden sen sorumlusun. Bir otomasyon aracı bu sorumluluğu ortadan kaldırmaz; yalnızca iş yükünü azaltır. eBay'in dropshipping ve satıcı politikaları zaman içinde değişebildiği için, başlamadan önce eBay'in resmi politika sayfalarını okumanı öneririz. Satış sonucu da vaat edilmez; ürün seçimi, fiyat ve rekabet sonucu etkiler.",
        "Her mağaza için 7 gün boyunca 50 ürüne kadar ücretsiz deneyebilirsin; deneme için kredi kartı gerekmez. Deneme sonrasında paket seçimi hesabından yapılır, sorularında canlı destek yardımcı olur.",
      ],
    },
  ],
  faq: [
    {
      q: "eBay dropshipping otomasyonu tam olarak ne yapar?",
      a: "Amazon'daki ürünleri eBay mağazana listeler, fiyatı maliyet ve komisyonlara göre hesaplar, fiyat ve stok değişimini sürekli izler, sipariş geldiğinde ürünü canlı doğrular ve takip numarasını eBay'e iletmene yardım eder. Karar verme yetkisi her zaman sende kalır.",
    },
    {
      q: "Mağazamı bağlamak güvenli mi?",
      a: "Bağlantı eBay'in resmi OAuth sistemiyle yapılır; şifreni paylaşmazsın. Erişim anahtarları şifrelenerek saklanır ve yetkiyi dilediğin zaman eBay hesabından iptal edebilirsin.",
    },
    {
      q: "Hangi eBay pazarları destekleniyor?",
      a: "ABD, Birleşik Krallık, Almanya ve Avustralya pazarları için fiyat hesaplaması ve politika kurulumu desteklenir. Her mağaza kendi pazarının ücret yapısına göre fiyatlanır.",
    },
    {
      q: "Zaten eBay'de ilanlarım var; sıfırdan mı başlamam gerekir?",
      a: "Hayır. İlan İçe Aktar özelliğiyle mevcut ilanlarını sisteme bağlayabilirsin. Sistem ilanı SKU'daki ASIN üzerinden Amazon ürünüyle eşleştirir, yalnızca tam emin olduğu eşleşmeleri onaylı sayar ve sen takibi açmadan hiçbir ilana dokunmaz.",
    },
    {
      q: "Fiyat ve stok ne sıklıkla güncellenir?",
      a: "Ürünler risk grubuna göre taranır: az stoklu veya çok satan ürünler yaklaşık 15 dakikada bir, normal ürünler saatlik, hareketsiz ürünler günde birkaç kez kontrol edilir.",
    },
    {
      q: "Ücretsiz deneme nasıl işliyor?",
      a: "Mağazanı bağladığında 7 gün boyunca 50 ürüne kadar ücretsiz kullanabilirsin. Deneme için kredi kartı gerekmez.",
    },
  ],
  relatedPosts: ["ebay-dropshipping-nasil-yapilir", "turkiyeden-ebayde-satis", "ebayde-satan-urun-bulma", "ebay-satis-limiti", "ebay-hesabi-askiya-alindi", "ebay-vero-nedir", "amazondan-ebaye-dropshipping"],
  tool: {
    path: "/ebay-kar-hesaplama",
    label: "eBay Kâr Hesaplama Aracı",
    description: "Maliyet, satış fiyatı ve komisyon oranıyla net kârını ve başabaş fiyatı hesapla.",
  },
};
