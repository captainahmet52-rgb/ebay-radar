import type { LandingPageContent } from "./types";

export const AMAZON_LANDING: LandingPageContent = {
  key: "amazon",
  path: "/amazon-otomasyonu",
  navLabel: "Amazon Otomasyonu",
  accent: "#f59e0b",
  metaTitle: "Amazon Otomasyonu ve Fiyat Takibi | Lean Automation",
  metaDescription:
    "Amazon satıcıları için otomasyon: depodan otomatik listeleme, pazara göre fiyat, stok takibi ve sipariş doğrulama tek panelde. 7 gün ücretsiz dene.",
  h1: "Amazon otomasyonu: listeleme, fiyat ve stok tek panelde",
  lead:
    "AmazonBot, ortak ürün deposundaki kazanan ürünleri Amazon mağazana kurallarına göre listeler; pazara özgü maliyetlerle fiyatı hesaplar, stok ve fiyat değişimini izler, sipariş geldiğinde ürünü yeniden doğrular.",
  statusNote:
    "AmazonBot motoru hazırdır; Amazon'un resmi API onayları tamamlandıkça satıcı hesaplarına açılır. Güncel durum için canlı destekle iletişime geçebilirsin.",
  sections: [
    {
      heading: "Amazon'da tekrar eden işleri otomatikleştirmek",
      paragraphs: [
        "Amazon'da satış yapmak; ürün bulmak, kâr hesaplamak, ilan açmak, fiyat ve stoğu güncel tutmak ve siparişleri takip etmek demektir. Ürün sayısı arttıkça bu işlerin elle yürütülmesi imkânsızlaşır. AmazonBot, bu işleri kurallara bağlayan bir motordur: sen kuralları ve hedefini belirlersin, motor tekrar eden işi yürütür.",
        "Motor, Lean Automation'ın diğer pazar yeri motorlarıyla aynı mantıkla çalışır: ortak depo beslenir, mağaza kuralları ürünleri süzer, fiyat maliyetten geriye doğru hesaplanır, yayına çıkan her ilan izlenir.",
      ],
    },
    {
      heading: "Ortak depo: ürünü sen aramak zorunda kalmazsın",
      paragraphs: [
        "Radar, AliExpress'teki ürünleri sürekli tarar; puanı, satış adedi ve marj kanıtı olan ürünleri skorlayıp ortak depoya yazar. Depo, ürünleri marka riskine karşı süzer. Mağazana yüklemek istediklerini bu havuzdan seçersin ya da oto yükleme kurallarının seçmesine bırakırsın.",
        "Bu yaklaşım, her satıcının aynı ürünü baştan araştırmasını gerektirmez; ürün başına yapılan hazırlıklar (metin, görsel) ortak depoda saklanır ve aynı ürünü listeleyen satıcılar tekrar masraf çıkarmaz.",
      ],
    },
    {
      heading: "Pazara özgü fiyatlandırma",
      paragraphs: [
        "Amazon pazarları arasındaki maliyet farkını yaratan şey çoğu zaman komisyon değil, vergidir. AmazonBot fiyatı her pazar için ayrı hesaplar. Amerika'da KDV yoktur; Birleşik Krallık'ta satış KDV'si ve Amazon ücretine binen KDV vardır; Birleşik Arap Emirlikleri ve Suudi Arabistan'da KDV ile birlikte gümrük de hesaba girer.",
        "Formül, ürün maliyeti ve kargoyu kura çevirir, gümrüğü ekler, ardından pazara ait KDV, kategori komisyonu ve hedef marjı düşerek satış fiyatını bulur. Marjı pazar başına ayarlayabilirsin. Kaynak fiyat tek taramada olağandışı sıçrarsa sistem fiyatı körlemesine güncellemek yerine ilanı duraklatır.",
      ],
      bullets: [
        "Amerika Birleşik Devletleri, Birleşik Krallık, BAE ve Suudi Arabistan pazarları",
        "KDV, gümrük, kur ve komisyon fiyata dahil edilir",
        "Pazar başına ayarlanabilir hedef marj",
      ],
    },
    {
      heading: "Listeleme ve marka/kısıt kontrolü",
      paragraphs: [
        "Depodaki ürün, mağazanın pazarında listelenmeden önce Amazon'un kendi kısıt kontrolünden geçirilir. Markalı veya onay gerektiren ürünlerde ilan açmaya çalışmak hesabı riske atar; bu yüzden kısıtlı ürün için ilan açılmaz.",
        "Oto Yükleme ekranında günlük limit, hedef marj ve ürün filtreleri gibi kuralları belirlersin; sistem bu kurallara uyan ürünleri her gün kendiliğinden listeler. Zamanlamayı sen seçersin.",
      ],
    },
    {
      heading: "Stok ve fiyat senkronu",
      paragraphs: [
        "Yalnızca listelenmiş ürünler taranır; böylece boşuna tarama maliyeti oluşmaz. Kaynakta fiyat veya stok değiştiğinde Amazon fiyatı yeniden hesaplanır, adet güncellenir. Kaynak stok biterse ilan duraklatılır; stok geri geldiğinde yeniden açılması sağlanır.",
      ],
    },
    {
      heading: "Sipariş yönetimi",
      subsections: [
        {
          heading: "Sipariş anı doğrulama",
          body: "Sipariş geldiğinde, ürün tedarik edilmeden önce kaynaktaki güncel stok ve fiyat yeniden çekilir. Stok bitmişse veya fiyat sıçramışsa sipariş risk olarak işaretlenir; böylece zararına bir siparişi fark etmeden karşılamazsın.",
        },
        {
          heading: "İsteğe bağlı otomatik sipariş",
          body: "Otomatik sipariş yalnızca sen mağaza ayarından açarsan çalışır. Açmazsan hiçbir sipariş senin adına verilmez.",
        },
        {
          heading: "Takip numarası senkronu",
          body: "Tedarikçi siparişine ait takip numarası düzenli aralıklarla çekilir ve siparişe işlenir; kargo durumunu panelden izlersin.",
        },
      ],
    },
    {
      heading: "Neden tek panel?",
      paragraphs: [
        "Amazon, eBay, Etsy ve Shopify motorları aynı ortak depoyu ve aynı fiyatlama mantığını kullanır. Bu, bir ürünü farklı kanallarda ayrı ayrı araştırmak zorunda kalmaman demektir. Hangi kanalda hangi kuralları kullanacağını her mağaza için ayrı belirlersin; her kanalın kendi paneli, kendi siparişleri ve kendi ayarları vardır.",
      ],
    },
    {
      heading: "Başlamadan önce bilmen gerekenler",
      paragraphs: [
        "Amazon'un satıcı politikaları, özellikle dropshipping, teslimat süresi ve marka kuralları hesabını doğrudan etkiler. Bir otomasyon aracı bu sorumluluğu ortadan kaldırmaz; yalnızca iş yükünü azaltır. Başlamadan önce Amazon'un resmi satıcı politikalarını okumanı, hedef pazarın teslimat beklentilerine uygun bir tedarik planı yapmanı öneririz. Satış sonucu vaat edilmez.",
        "Her mağaza için 7 gün boyunca 50 ürüne kadar ücretsiz deneyebilirsin; deneme için kredi kartı gerekmez. AmazonBot'un hesabına açılma durumu için canlı destek sana yardımcı olur.",
      ],
    },
  ],
  faq: [
    {
      q: "AmazonBot nedir?",
      a: "Lean Automation'ın Amazon motorudur. Ortak depodaki ürünleri mağazana kurallarına göre listeler, pazara özgü maliyetlerle fiyatı hesaplar, stok ve fiyatı izler, siparişleri doğrular.",
    },
    {
      q: "AmazonBot şu an kullanılabilir mi?",
      a: "Motor hazırdır; Amazon'un resmi API onayları tamamlandıkça satıcı hesaplarına açılır. Güncel durum için canlı destek ekibine yazabilirsin. eBay motoru ise tam aktiftir.",
    },
    {
      q: "Hangi Amazon pazarları destekleniyor?",
      a: "Amerika Birleşik Devletleri, Birleşik Krallık, Birleşik Arap Emirlikleri ve Suudi Arabistan pazarları için fiyat hesaplaması ve listeleme altyapısı bulunur.",
    },
    {
      q: "Fiyat nasıl hesaplanıyor?",
      a: "Ürün maliyeti ve kargo kura çevrilir, gümrük eklenir; ardından pazarın KDV'si, kategori komisyonu ve belirlediğin hedef marj hesaba katılarak satış fiyatı bulunur.",
    },
    {
      q: "Siparişler otomatik mi veriliyor?",
      a: "Otomatik sipariş, yalnızca mağaza ayarından kendin açarsan çalışır. Kapalıyken hiçbir sipariş senin adına verilmez; sipariş doğrulama ise her durumda çalışır.",
    },
    {
      q: "Ücretsiz deneme var mı?",
      a: "Evet. Mağazanı bağladığında 7 gün boyunca 50 ürüne kadar ücretsiz kullanabilirsin; deneme için kredi kartı gerekmez.",
    },
  ],
  relatedPosts: ["amazondan-ebaye-dropshipping", "ebay-dropshipping-nasil-yapilir", "ebayde-satan-urun-bulma", "turkiyeden-ebayde-satis"],
};
