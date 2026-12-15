import type { BlogPost } from "./types";

export const EBAY_DROPSHIPPING_POST: BlogPost = {
  slug: "ebay-dropshipping-nasil-yapilir",
  title: "eBay Dropshipping Nasıl Yapılır? 2026 Başlangıç Rehberi",
  description:
    "eBay'de dropshipping'e nasıl başlanır? Ürün seçimi, fiyat hesabı, ilan kalitesi, stok takibi ve hesap sağlığı için adım adım Türkçe başlangıç rehberi.",
  date: "2026-12-14",
  category: "Başlangıç",
  landingPath: "/ebay-dropshipping-otomasyonu",
  landingLabel: "eBay dropshipping otomasyonu",
  related: ["amazondan-ebaye-dropshipping", "turkiyeden-ebayde-satis", "ebayde-satan-urun-bulma", "ebay-satis-limiti"],
  tool: { path: "/ebay-kar-hesaplama", label: "eBay kâr hesaplama aracı" },
  intro:
    "eBay'de dropshipping, elinde stok tutmadan satış yapmanın en bilinen yollarından biridir. Ama kâğıt üzerinde basit görünen model, uygulamada fiyat hesabı, stok takibi ve hesap sağlığı gibi birçok ayrıntı barındırır. Bu rehber, ilk ilanını açmadan önce bilmen gereken adımları sıraya koyuyor.",
  sections: [
    {
      heading: "Dropshipping nedir ve eBay'de nasıl işler?",
      paragraphs: [
        "Dropshipping modelinde ürünü satın alıp depoda bekletmezsin. Alıcı eBay'de senin ilanından sipariş verir; sen de aynı ürünü bir tedarikçiden satın alırsın ve tedarikçi ürünü alıcıya gönderir. Gelirin, alıcıdan aldığın tutar ile tedarikçiye ödediğin tutar ve eBay ücretleri arasındaki farktır.",
        "Bu modelin cazibesi düşük başlangıç maliyetidir: stok yatırımı yoktur, ürün çeşitliliğini hızlıca artırabilirsin. Bedeli ise kontrolü azaltmasıdır. Ürünün stokta olup olmadığı, ne kadar sürede ulaşacağı ve paketin hangi kalitede geleceği büyük ölçüde senin elinde değildir; ama alıcıya karşı sorumlu olan yine sensin.",
      ],
    },
    {
      heading: "Başlamadan önce: politikaları oku, hesabı hazırla",
      paragraphs: [
        "İlk adım, eBay'in dropshipping ve satıcı politikalarını resmi yardım sayfalarından okumaktır. Politikalar zaman içinde değişir ve tedarik kaynağına göre farklı sonuçlar doğurur; bu yüzden bir blog yazısına ya da eski bir videoya güvenmek yerine güncel kuralı doğrudan eBay'den kontrol et. Genel prensip hep aynıdır: satıcı olarak sipariş, teslimat, iade ve müşteri iletişiminden sen sorumlusun.",
        "Türkiye'den satış yapıyorsan hesap açma koşullarını, ödemelerin nasıl alınacağını ve vergi yükümlülüklerini baştan netleştir. Bu konularda güncel mevzuatı ve bir mali müşavirin görüşünü kontrol etmek, sonradan yaşanacak sürprizleri azaltır. Yeni hesaplarda eBay satış limitleri uygulayabilir; ilk haftalarda az sayıda ilanla başlamak bu yüzden normaldir.",
      ],
    },
    {
      heading: "Ürün seçimi: neye bakmalısın?",
      paragraphs: [
        "Dropshipping'de başarının büyük kısmı doğru ürünü seçmekle ilgilidir. Bir ürünün listeye girmesi için şu soruların cevabı net olmalıdır:",
      ],
      bullets: [
        "Talep var mı? eBay'de benzer ürünler gerçekten satılıyor mu, satış hızı nasıl?",
        "Marj yeterli mi? Tüm ücretler düşüldükten sonra kâr kalıyor mu?",
        "Marka riski var mı? Markalı ürünlerde marka sahibinin ilanı kaldırtma ihtimali yüksektir.",
        "Ürün kırılgan, büyük ya da ağır mı? Bunlar hasar, iade ve kargo masrafı riskini artırır.",
        "Tedarik güvenilir mi? Stok sık bitiyorsa ya da fiyat sık oynuyorsa takip yükü artar.",
        "Çok ucuz mu? Çok düşük fiyatlı ürünlerde sabit sipariş ücretleri marjı yer.",
      ],
    },
    {
      heading: "Fiyat hesabı: kârı maliyetten geriye doğru kur",
      paragraphs: [
        "Fiyatı tahminle koymak, dropshipping'de en pahalı hatalardan biridir. Doğru yöntem geriye doğru hesaplamaktır: hedeflediğin net kârı ve eBay'in aldığı payı satış fiyatından düşünce, tedarik maliyetinin karşılanması gerekir. Basit biçimiyle satış fiyatı, tedarik maliyetinin (1 − eBay ücret oranı − hedef kâr oranı) değerine bölünmesiyle bulunur. Sipariş başına sabit ücretler varsa onları da maliyete eklemelisin.",
        "Yalnızca hesabı göstermek için varsayımsal bir örnek: tedarik maliyeti 20, eBay ücret oranı yüzde 13, hedef kâr yüzde 15 olsun. Satış fiyatı 20 / (1 − 0,13 − 0,15) = yaklaşık 27,8 çıkar. Gerçek ücret oranı kategoriye ve pazara göre değişir; ayrıca bazı pazarlarda ücretlere KDV, uluslararası işlem ve kur çevrim ücretleri de binebilir. Rakamları kullanmadan önce eBay'in güncel ücret sayfasını kontrol et.",
        "Fiyat bir kez hesaplanıp bırakılacak bir değer değildir. Tedarikçinin fiyatı değişirse kâr marjın da değişir. Bu yüzden bir taban fiyat belirlemek ve fiyatı düzenli olarak yeniden hesaplamak gerekir.",
      ],
    },
    {
      heading: "İlan kalitesi: başlık, görsel ve ürün özellikleri",
      paragraphs: [
        "Tedarikçinin başlığını ve görsellerini olduğu gibi kopyalamak hem satış performansını düşürür hem de risk taşır. Başlık, alıcının aradığı kelimeleri doğal biçimde içermeli; gereksiz süs kelimeleri ve abartılı iddialar içermemelidir. Görseller net, ürünü doğru gösteren ve eBay'in görsel kurallarına uygun olmalıdır.",
        "eBay'de ürün özellikleri (item specifics) de görünürlüğü etkiler. Marka, model, renk, beden gibi alanları eksiksiz ve doğru doldurmak, ilanın filtrelerde ve aramalarda çıkmasına yardımcı olur. Renk ve beden seçenekleri olan ürünleri tek bir varyasyonlu ilanda toplamak, alıcıya seçim kolaylığı sağlar.",
      ],
    },
    {
      heading: "Kargo, teslim süresi ve iade",
      paragraphs: [
        "Alıcı ürünün ne zaman geleceğini bilmek ister. Tedarikçinin gerçek gönderim ve teslim sürelerini bilmeden verdiğin söz, gecikmelerde doğrudan şikâyete döner. İlan sürelerini tedarikçinin gerçek performansına göre güvenli bir payla ayarla; teslim sürelerini olduğundan kısa göstermek kısa vadede satışı artırsa da uzun vadede hesabına zarar verir.",
        "İade politikanı da baştan düşün. Ücretsiz iade alıcı güvenini artırabilir, ama iadeyi karşılayacak bir planın olmadan açık verebilirsin. Hasarlı veya yanlış ürün gelirse tedarikçiyle süreci nasıl yöneteceğini önceden bilmelisin.",
      ],
    },
    {
      heading: "Stok ve fiyat takibi neden hayati?",
      paragraphs: [
        "Dropshipping'de en kritik risk, elinde olmayan ürünü satmaktır. Tedarikçide stok biterken ilanın yayında kalırsa, alıcı sipariş verir ama sen gönderemezsin. Siparişi iptal etmek zorunda kalırsın ve bu, satıcı performansına olumsuz yansır. Tedarikçi fiyatı arttığında ilan eski fiyatta kalırsa, siparişi zararına karşılamak zorunda kalabilirsin.",
        "Bu yüzden ürünlerin stok ve fiyatı düzenli kontrol edilmeli, stok bitince ilan hızla durdurulmalı, fiyat değişince satış fiyatı yeniden hesaplanmalıdır. Ayrıca sipariş geldiği anda, sipariş işlenmeden önce tedarikçideki güncel durumu bir kez daha doğrulamak ek bir güvenlik katmanı sağlar. Yüzlerce ilanın olduğu bir mağazada bunu elle yapmak mümkün değildir.",
      ],
    },
    {
      heading: "Hesap sağlığı: yavaş ve sürdürülebilir büyü",
      paragraphs: [
        "eBay, satıcıları iptal oranı, geç gönderim, çözülmeyen vakalar ve alıcı şikâyetleri gibi ölçütlerle değerlendirir. Eşiklerin altına düşmek hesabın kısıtlanmasına yol açabilir. Yeni hesabın hızla yüzlerce ilan açması, hem satış limitlerine hem de güven sorunlarına yol açar.",
        "Küçük başla: az sayıda ürünle başla, süreci gözlemle, aksaklıkları düzelt, sonra ölçeklen. Alıcı mesajlarına hızlı ve nazik cevap ver, açılan vakaları süresi dolmadan yanıtla. Markalı ürünlerden uzak durmak, marka şikâyeti kaynaklı ilan kaldırmalarını önleyen en etkili adımlardan biridir.",
      ],
    },
    {
      heading: "Yeni satıcıların sık yaptığı hatalar",
      paragraphs: ["Dropshipping'e yeni başlayanların düştüğü tuzaklar genellikle birbirine benzer:"],
      bullets: [
        "Fiyatı tahminle koyup eBay ücretlerini ve sabit sipariş ücretini hesaba katmamak.",
        "Tedarikçinin başlık ve görsellerini aynen kopyalamak.",
        "İlk günden yüzlerce ilan açmak.",
        "Stok bitince ilanı durdurmayı unutmak.",
        "Markalı ürünleri \"nasıl olsa satılıyor\" diye listelemek.",
      ],
    },
    {
      heading: "İlk 30 günlük basit yol haritası",
      paragraphs: ["Sıfırdan başlıyorsan aşağıdaki sıra, riski düşük tutarak öğrenmeni sağlar:"],
      steps: [
        "eBay'in dropshipping ve satıcı politikalarını resmi sayfalardan oku.",
        "Hesabı aç, ödeme ve vergi konularını netleştir.",
        "Düşük riskli (markasız, dayanıklı, makul fiyatlı) birkaç ürün seç.",
        "Fiyatı maliyetten geriye doğru hesapla, taban fiyat belirle.",
        "Her ürün için özgün başlık, görsel ve ürün özellikleri hazırla.",
        "Az sayıda ilanla yayına çık; stok ve fiyat değişimini takip et.",
        "İlk siparişleri dikkatle işle, teslim sürelerini ve iade sürecini gözlemle.",
        "Süreç oturunca ilan sayısını kademeli artır.",
      ],
    },
    {
      heading: "Otomasyon ne zaman mantıklı?",
      paragraphs: [
        "Birkaç ilanda her şeyi elle yönetebilirsin. İlan sayısı arttıkça fiyat hesabı, stok kontrolü, ilan metni hazırlama ve sipariş doğrulama gibi tekrar eden işler zamanının büyük kısmını alır. Bu noktada otomasyon, hatayı azaltan ve zamanı geri kazandıran bir araca dönüşür.",
        "Lean Automation, Amazon'daki ürünleri eBay mağazana otomatik listeler; fiyatı maliyet ve komisyonlara göre hesaplar, stok ve fiyatı sürekli izler, sipariş geldiğinde ürünü canlı doğrular. Ayrıntıları eBay dropshipping otomasyonu sayfasında bulabilir, mağazanı bağlayarak 7 gün boyunca 50 ürüne kadar ücretsiz deneyebilirsin. Bir araç kararları senin yerine vermez ve satış sonucu vaat etmez; ama tekrar eden işi azaltarak dikkatini ürün seçimi ve müşteri deneyimine verebilmeni sağlar.",
      ],
    },
  ],
};
