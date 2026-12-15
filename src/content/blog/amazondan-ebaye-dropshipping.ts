import type { BlogPost } from "./types";

export const AMAZON_TO_EBAY_POST: BlogPost = {
  slug: "amazondan-ebaye-dropshipping",
  title: "Amazon'dan eBay'e Dropshipping: Adım Adım Rehber",
  description:
    "Amazon'dan eBay'e dropshipping nasıl yapılır? ASIN seçimi, fiyat hesabı, ilan hazırlığı, sipariş akışı ve dikkat edilmesi gereken riskler adım adım anlatıldı.",
  date: "2026-12-14",
  category: "Süreç",
  landingPath: "/ebay-dropshipping-otomasyonu",
  landingLabel: "eBay dropshipping otomasyonu",
  related: ["ebay-dropshipping-nasil-yapilir", "ebayde-satan-urun-bulma", "ebay-vero-nedir", "ebay-satis-limiti"],
  tool: { path: "/ebay-kar-hesaplama", label: "eBay kâr hesaplama aracı" },
  intro:
    "Amazon'dan eBay'e dropshipping, ürünü Amazon'da bulup eBay'de satma fikrine dayanır. Fikir basit; asıl iş, süreci hatasız ve sürdürülebilir biçimde yürütmektir. Bu yazıda sürecin her adımını ve her adımda dikkat etmen gereken noktaları sırayla anlatıyoruz.",
  sections: [
    {
      heading: "Süreç genel olarak nasıl işler?",
      paragraphs: [
        "Akışı beş halkalı bir zincir olarak düşünebilirsin: Amazon'da satılabilir bir ürün bulursun, fiyatı maliyetten geriye doğru hesaplayıp eBay'de listelersin, alıcı sipariş verince ürünü Amazon'dan alıcının adresine gönderilecek şekilde satın alırsın, takip numarasını eBay'e iletirsin ve süreç boyunca fiyat ile stoğu izlersin.",
        "Bu zincirdeki her halka, yanlış yapıldığında zarar üretir: yanlış ürün seçimi satışsız ilan, yanlış fiyat zararına satış, yanlış sipariş doğrulaması iptal ve olumsuz satıcı metriği demektir. Aşağıda adımları tek tek ele alıyoruz.",
      ],
    },
    {
      heading: "Önce kuralları kontrol et",
      paragraphs: [
        "Başlamadan önce eBay'in dropshipping politikasını ve Amazon'un satın alma ile gönderim koşullarını resmi sayfalardan oku. Bu kurallar zaman içinde değişir ve kaynağın başka bir pazar yeri olması bazı ek koşullar getirebilir. Burada anlatılanlar genel bir çerçevedir; güncel ve bağlayıcı olan her zaman platformların kendi politika sayfalarıdır.",
        "Genel prensip değişmez: alıcıya karşı sorumlu olan sensin. Ürün gelmezse, hasarlı gelirse ya da iade edilmek istenirse alıcı seninle muhatap olur; Amazon'la değil.",
      ],
    },
    {
      heading: "1. Adım: Amazon'da doğru ürünü bul",
      paragraphs: [
        "Amazon her ürüne ASIN adı verilen benzersiz bir kimlik atar. Dropshipping iş akışının tamamı bu kimlik üzerinden yürür: ürünleri ASIN ile listeler, fiyat ve stoğu ASIN ile takip edersin. ASIN'leri elle toplayabilir, bir tarayıcı eklentisiyle toplu çekebilir ya da toplu liste olarak yükleyebilirsin.",
        "Ürün seçerken Amazon tarafında şunlara bak:",
      ],
      bullets: [
        "Yorum sayısı ve puanı: Düşük puanlı ürün iade ve şikâyet demektir.",
        "Teslimat durumu: Hızlı teslim edilen ve stoğu istikrarlı ürünler eBay'de güvenli teslim sözü vermeni kolaylaştırır.",
        "Fiyat istikrarı: Fiyatı sürekli oynayan ürün takip yükünü artırır.",
        "Marka durumu: Markalı ürünler marka şikâyeti riskini yükseltir.",
        "Satıcı: Ürünü Amazon'un kendisi ya da köklü bir satıcı sunuyorsa stok daha öngörülebilir olur.",
      ],
    },
    {
      heading: "2. Adım: Fiyatı geriye doğru hesapla",
      paragraphs: [
        "eBay fiyatını belirlerken Amazon'daki fiyat yalnızca başlangıçtır. Üzerine eBay'in kategoriye bağlı satış komisyonunu, sipariş başına sabit ücreti ve hedef kârını koymalısın. Satış fiyatı, Amazon maliyetinin (1 − eBay ücret oranı − hedef kâr oranı) değerine bölünmesiyle yaklaşık olarak bulunur.",
        "Amazon ve eBay'in farklı ülkelerde olması hesabı karmaştırır. Birleşik Krallık ya da Almanya gibi pazarlarda eBay ücretlerine KDV binebilir, bazı pazarlarda düzenleme ücreti vardır, para birimi farkı kur çevrim ücreti doğurabilir ve uluslararası satışlarda ek işlem ücretleri olabilir. Amazon'dan farklı bir ülkenin eBay pazarına satıyorsan ayrıca ithalat vergisi ya da gümrük ve uluslararası kargo gibi kalemleri de maliyete katmak zorundasın. Bu kalemleri atlarsan gerçek marjın, hesapladığından düşük çıkar.",
        "Çok ucuz ürünlerden kaçınmak da akıllıca bir kuraldır: sabit ücretler düşük fiyatlı üründe marjın büyük kısmını yer. Bir taban fiyat belirle; hesaplanan fiyat bu tabanın altında kalıyorsa ürünü hiç listeleme.",
      ],
    },
    {
      heading: "3. Adım: Özgün bir eBay ilanı hazırla",
      paragraphs: [
        "Amazon'daki başlığı, açıklamayı ve görselleri olduğu gibi eBay'e taşımak iki açıdan sorunludur. Birincisi, bu içerikler başkasına aittir ve telif sorunu doğurabilir. İkincisi, eBay'in arama düzenine uygun olmayabilir. Kendi başlığını, kendi açıklamanı ve kendi ürün özelliklerini hazırlamak hem güvenli hem daha etkilidir.",
        "Başlıkta alıcının gerçekten arayacağı kelimeleri kullan, marka ve model gibi bilgileri doğru yaz. Ürün özelliklerini (renk, beden, malzeme, uyumluluk) eksiksiz doldur. Renk ve beden seçenekleri olan ürünlerde Amazon'da her seçenek ayrı bir ASIN olabilir; eBay'de bunları tek bir varyasyonlu ilan altında toplamak alıcı için daha düzenli bir deneyim sunar.",
        "Ürünün markalı olup olmadığını listelemeden önce kontrol et. Marka sahipleri, eBay'in marka koruma programı aracılığıyla ilanları kaldırtabilir ve tekrar eden kaldırmalar hesabını riske atar. Detaylar için eBay VeRO rehberimize bakabilirsin.",
      ],
    },
    {
      heading: "4. Adım: Siparişi doğrula, sonra satın al",
      paragraphs: [
        "Alıcı sipariş verdiğinde ilk iş, siparişi işlemeden önce Amazon'daki güncel durumu kontrol etmektir. Ürünün hâlâ stokta olduğundan ve fiyatın marjını öldürecek kadar yükselmediğinden emin ol. Ürün tükenmişse ya da fiyat zararına çıkmışsa siparişi iptal etmen gerekebilir; bunu mümkün olduğunca erken yapmak, geç ve sorunlu iptallerden daha az zarar verir.",
        "Her şey uygunsa ürünü Amazon'dan satın alırken teslimat adresi olarak eBay alıcısının adresini gir. Pakette fiyat bilgisi ya da fatura gibi alıcının görmemesi gereken belgelerin bulunmamasına dikkat et; Amazon'un gönderim ve hediye seçeneklerini, eBay'in bu konudaki koşullarını önceden kontrol et. Alıcı için ambalajın nasıl göründüğü de deneyimin parçasıdır.",
      ],
    },
    {
      heading: "5. Adım: Takip numarasını yükle ve alıcıyı bilgilendir",
      paragraphs: [
        "Ürün kargoya verildiğinde kargo firması bir takip numarası üretir. Bu numarayı kargo firmasıyla birlikte eBay siparişine yüklemelisin. eBay, takip bilgisinin zamanında yüklenmesini satıcı performansının bir parçası olarak değerlendirir. Takip numarası geçerli ve izlenebilir olmalıdır; geçersiz numara yüklemek alıcı güvenini ve hesabını zedeler.",
        "Alıcı mesaj gönderirse hızlı ve nazik yanıtla. \"Ürünüm nerede?\" sorusu en sık gelen mesajdır; takip bilgisini paylaşmak çoğu zaman yeterlidir. Mesajlarda eBay dışına yönlendiren bağlantı, telefon ya da e-posta paylaşma; eBay bunu yasaklar.",
      ],
    },
    {
      heading: "6. Adım: Stok ve fiyatı sürekli izle",
      paragraphs: [
        "İlan yayında olduğu sürece Amazon fiyatı ve stoğu değişebilir. Fiyat düşerse marjın artar ama rekabetçi kalmak için fiyatı indirmek isteyebilirsin; fiyat artarsa zarar yazmamak için eBay fiyatını yükseltmek zorundasın. Stok bittiğinde ilanı durdurmazsan, elinde olmayan ürünü satmış olursun.",
        "Bu izleme yüzlerce ürün için elle yürütülemez. Ürünleri riske göre gruplamak mantıklıdır: az stoklu ya da çok satan ürünler sık, sakin ürünler daha seyrek kontrol edilir. Stok bittiğinde ilanı silmek yerine duraklatmak, stok geri geldiğinde ilanın hızla yeniden açılmasını sağlar.",
      ],
    },
    {
      heading: "Dikkat edilmesi gereken riskler",
      paragraphs: ["Bu süreçte en sık karşılaşılan sorunları ve çözümlerini şöyle özetleyebiliriz:"],
      bullets: [
        "Fiyat sıçraması: Amazon fiyatı ani arttıysa güncellemeden önce doğrulamak, hatalı bir veri yüzünden yanlış fiyat yazmanı önler.",
        "Gecikmeli teslim: Alıcıya verdiğin teslim süresini Amazon'un gerçek teslim performansına göre belirle.",
        "İade zinciri: Alıcı ürünü iade ederse ürünün nereye döneceğini ve iadenin nasıl işleyeceğini önceden planla.",
        "Marka şikâyetleri: Riskli markaları listeleme.",
        "Hızlı büyüme: Yeni hesapta ilan sayısını kademeli artır.",
      ],
    },
    {
      heading: "İlan başına hızlı kontrol listesi",
      paragraphs: ["Her yeni ürünü listelemeden önce şu sorulara evet diyebiliyor olmalısın:"],
      steps: [
        "Ürün markasız ya da marka riski düşük mü?",
        "Amazon'da puanı ve yorum sayısı yeterli mi?",
        "Tüm ücretler ve olası ek maliyetler düşüldükten sonra hedef kârım kalıyor mu?",
        "Başlığı, açıklamayı ve ürün özelliklerini kendim hazırladım mı?",
        "Stok ve fiyatı düzenli takip edeceğim bir düzenim var mı?",
        "Alıcıya vereceğim teslim süresi gerçekçi mi?",
      ],
    },
    {
      heading: "Süreci otomatikleştirmek",
      paragraphs: [
        "Yukarıdaki altı adımın hepsi tekrar eden işlerdir ve ilan sayısı arttıkça elle yürütmek zorlaşır. Lean Automation bu zinciri uçtan uca destekler: ASIN'leri depona toplar, ilan içeriğini yapay zekayla hazırlar, fiyatı maliyet ve pazara göre hesaplar, stok ve fiyatı risk grubuna göre izler, sipariş geldiğinde Amazon'daki güncel durumu doğrular.",
        "Kararlar sende kalır: kâr marjını, taban fiyatı, günlük yükleme limitini ve hangi ilanın takibe alınacağını sen belirlersin. eBay dropshipping otomasyonu sayfasından özellikleri inceleyebilir, 7 gün boyunca 50 ürüne kadar ücretsiz deneyebilirsin. Hiçbir araç satış garantisi vermez; ama tekrar eden işi azaltarak daha az hata yapmanı sağlar.",
      ],
    },
  ],
};
