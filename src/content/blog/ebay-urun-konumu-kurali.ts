import type { BlogPost } from "./types";

export const EBAY_URUN_KONUMU_POST: BlogPost = {
  slug: "ebay-urun-konumu-kurali",
  title: "eBay Ürün Konumu Kuralı: ABD'den Gönderim",
  description: "eBay ürün konumu kuralını ve Türkiye'den açılan hesaplarda ABD çıkışlı ilan için gereken depo onayı ile kontrol adımlarını öğren.",
  date: "2026-12-31",
  category: "Hesap Güvenliği",
  landingPath: "/ebay-dropshipping-otomasyonu",
  landingLabel: "eBay dropshipping otomasyonu",
  intro: "eBay'de ürün konumu, ürünün gerçekten kargoya verileceği yeri anlatır. Amazon ABD'den ABD'deki alıcıya gönderim yapılıyorsa ilanda doğru konumu göstermek, alıcının kargo ve teslimat beklentisini doğru kurmasına yardımcı olur. Türkiye'den açılmış hesaplarda ABD konumuyla listeleme için eBay'in depo veya ara depo bilgilerini onaylaması gerekebilir. Süreci, ilan öncesi kontrolleri ve Lean Automation'daki ilgili adımları birlikte inceleyelim.",
  related: ["amazondan-ebaye-dropshipping", "ebayde-satan-urun-bulma", "ebay-satis-limiti", "ebay-dropshipping-nasil-yapilir"],
  sections: [
    { heading: "Ürün konumu neyi ifade eder?", paragraphs: [
      "eBay'in Item location policy kuralına göre ilandaki konum, ürünün gerçekten gönderildiği yeri göstermelidir. Şehir, ülke ve posta kodunu doğru yazmalısın. Başlık, açıklama ve ürün özellikleri de aynı konum bilgisini desteklemeli; bir alanda ABD, başka bir alanda Türkiye yazması alıcıyı yanıltabilir.",
      "Konum yalnızca arama ekranında görünen bir alan değildir. Alıcı, ürünü nereden bekleyeceğini, kargo ücretini ve teslimat süresini bu bilgiye göre değerlendirir. Bu yüzden konumu daha cazip görünmesi için seçemezsin. Ürünün fiilî gönderim yeri değiştiyse ilan bilgilerini de gerçek duruma göre gözden geçirmen gerekir."
    ] },
    { heading: "Takip kaydıyla aynı bilgiyi ver", paragraphs: [
      "Satıştan sonra yüklediğin takip numarasının gösterdiği gönderi çıkış yeri, ilandaki konumla eşleşmelidir. İlan ABD çıkışlı görünürken taşıyıcı kaydı başka bir ülkeden başlayan gönderi gösteriyorsa iki kayıt arasında açıklanması gereken bir tutarsızlık oluşur. Takip bilgisini eklemeden önce taşıyıcının kaydını açıp gönderinin nereden kabul edildiğini kontrol et.",
      "Birden fazla tedarik veya gönderim akışı kullanıyorsan her siparişin kaynağını ayrı doğrula. Aynı ilandaki tüm siparişler aynı depodan çıkıyormuş gibi varsayma. Takip numarasının güncel ve doğru siparişe ait olduğunu, taşıyıcı ekranındaki ilk hareketi ve ilan konumunu birlikte karşılaştır."
    ] },
    { heading: "ABD'den gönderilen ürünün gerçek yeri", paragraphs: [
      "Ürün Amazon ABD'den ABD'deki alıcıya gönderiliyorsa gerçek gönderim yeri ABD'dir. Ancak Türkiye'den açılan eBay hesaplarında ilanlar varsayılan olarak Türkiye konumuyla oluşabilir. Hesabın kayıt ülkesini, ürünün gönderim ülkesinden ayrı düşün: biri satıcı hesabının bilgisi, diğeri ürünün fiilen yola çıktığı yerdir.",
      "Türkiye hesabında ABD konumu kullanabilmek için eBay'in satıcının ABD'deki depo veya ara depo belgesini ya da ABD şirketi bilgilerini onaylaması gerekir. eBay'in istediği belge türünü kendi hesabındaki bildirim ve resmi destek kanallarından kontrol et. Belgenin gönderilmesi onay garantisi vermez; inceleme ve sonuç eBay'e bağlıdır. Onay gelmeden ilan konumunu gerçeğe aykırı biçimde değiştirme."
    ] },
    { heading: "Lean Automation'da konum seçimi", paragraphs: [
      "ABD'de kayıtlı hesap Lean Automation tarafından otomatik algılanır ve ABD konumlu listeleme yapılır. Türkiye hesabında eBay onayı geldikten sonra paneldeki ‘Amerika çıkışlı listelemeyi dene’ düğmesiyle bir test başlatabilirsin. Test başarılı olursa bundan sonra oluşturulan yeni ilanlar ABD konumlu açılır.",
      "Bu test, eBay'in hesabın için tanımladığı onayın yerine geçmez; onay geldikten sonraki bağlantı ve listeleme ayarını kontrol eder. Testi çalıştırmadan önce eBay hesabındaki konum izninin ve belge değerlendirmesinin tamamlandığını doğrula. Sonucu panelde gör; başarısız olursa ilanları ABD konumuyla açmaya zorlamak yerine eBay bildirimlerini ve bağlantı durumunu incele.",
      "Ayar yayındaki ilanları kendiliğinden başka konuma taşımaz. Önceden oluşturulmuş ilanları ayrı ayrı açıp konum alanını kontrol etmen gerekir. Ayrıca konum ayarı kargo, iade veya ödeme politikalarını değiştirmez; bu politikaları kendi koşullarına göre ayrı yönetmelisin."
    ] },
    { heading: "İlanı açmadan önce uygulayacağın kontroller", paragraphs: ["Her ilan için kısa bir doğrulama sırası belirlemek, farklı alanlarda çelişen bilgi bırakmanı önler. Ürünün kaynağı veya gönderim yöntemi değiştiğinde bu kontrolleri yeniden yap:",], bullets: [
      "Ürünün fiilen nereden yola çıkacağını tedarik akışından doğrula; şehir, ülke ve posta kodunu buna göre gir.",
      "Başlık, açıklama ve ürün özelliklerinde başka bir gönderim konumu ya da bununla çelişen ifade bulunmadığını kontrol et.",
      "Satış sonrası taşıyıcı takip kaydındaki çıkış yerini ilan konumuyla karşılaştır; takip numarasının doğru siparişe ait olduğunu teyit et.",
      "eBay'in depo veya ara depo onayıyla ilgili e-posta ve hesap bildirimlerini takip et; istenen bilgiyi aynı hesap üzerinden yanıtla.",
      "İlan yayına girdikten sonra alıcı görünümündeki konum bilgisini kontrol et ve kayıtlarında kullanılan gönderim akışını not et."
    ] },
    { heading: "Tutarsızlık fark edersen neyi gözden geçir?", paragraphs: [
      "İlan konumu ile takip kaydı uyuşmuyorsa önce hangi bilginin yanlış olduğunu bul. Sipariş kaydını, tedarikçinin gönderim bilgisini ve taşıyıcı hareketlerini incele. Sorun yanlış ilan alanından kaynaklanıyorsa ilgili ilanı düzelt; gönderim yeri değişmişse yeni duruma göre konumu ve açıklamayı güncelle. Bilgiyi doğrulamadan aynı metni başka ilanlara kopyalama.",
      "eBay'den politika bildirimi geldiyse bildirimin hangi ilanı ve hangi alanı işaret ettiğini oku. İlan kaldırılabilir, uyarı veya kısıtlama uygulanabilir, hesap askıya alınabilir. Sonucun ne olacağını önceden garanti etmek mümkün değildir. Bildirimde istenen işlemi eBay'in kendi panelinden takip et ve destekle iletişim kurarken ilan kimliğini ve doğru gönderim kayıtlarını hazır bulundur."
    ] },
    { heading: "Doğru konum alıcı beklentisini netleştirir", paragraphs: [
      "Alıcı, ürünün nereden geleceğini ve teslimata ilişkin beklentisini ilan bilgisinden çıkarır. Konum, açıklama ve takip kaydı birbiriyle uyumlu olduğunda ürünün yolculuğu daha anlaşılır olur; satıcı olarak sen de siparişin hangi gönderim akışında olduğunu daha kolay denetlersin. Bu, satış veya hesap sonucu garantisi değildir; ilanın doğru bilgi vermesi için temel bir kontroldür.",
      "Mağazanı yönetirken ürün seçimi, ilan hazırlığı ve gönderim doğrulamasını aynı akışın parçaları olarak planla. Ürün bulma ve Amazon'dan eBay'e gönderim işleyişini ilgili rehberlerde inceleyebilir, yeni hesabın ilan sınırlarını da kendi eBay panelinden takip edebilirsin."
    ] },
    { heading: "Alıcı konumu sorarsa nasıl cevap verilir?", paragraphs: [
      "Alıcı ürünün nereden gönderileceğini sorarsa kısa ve doğrudan yanıt ver. Ürünün fiilen yola çıkacağı ülkeyi ve ilanda yer alan gönderim bilgisini belirt; emin olmadığın bir şehir, depo veya taşıyıcı ayrıntısını tahmin ederek ekleme. Yanıtın ilanla ve mevcut sipariş kaydıyla tutarlı olmalı. Ürün henüz gönderilmediyse bunu açıkça söyleyebilir, takip bilgisinin taşıyıcı tarafından oluşturulmasını beklediğini belirtebilirsin.",
      "Teslimat için kesin gün sözü verme. Taşıyıcı hareketleri, gümrük işlemleri ve taşıma koşulları değişebileceğinden, ilandaki tahmini süreyi referans göster ve güncel takip bilgisini esas al. Alıcının sorusunu yanıtlamak için eBay mesajlarını kullan; iletişimi platform dışına taşımaya çalışma. Böylece konuşma sipariş kaydıyla birlikte kalır ve verilen bilginin daha sonra kontrol edilmesi kolaylaşır."
    ], bullets: [
      "İlandaki ülke ve konum bilgisini kontrol ettikten sonra aynı bilgiyi sade biçimde aktar.",
      "Sipariş gönderildiyse takip kaydındaki mevcut taşıyıcı bilgisini paylaş; henüz hareket görünmüyorsa bunu olduğundan farklı anlatma.",
      "Kesin teslim tarihi yerine ilanda görünen tahmini aralığa ve taşıyıcı takibine yönlendir.",
      "Yanıtı eBay mesajları içinde tut ve alıcının sorusuna odaklan.",
      "Konum bilgisinde hata fark edersen önce kaynağı doğrula, ardından ilanı ve alıcıya verdiğin bilgiyi tutarlı hale getir."
    ] },
    { heading: "Konum kaynaklı sorunlar ve ilk adımlar", paragraphs: [
      "eBay'den ürün konumu veya gönderim bilgisiyle ilgili politika e-postası gelirse önce mesajın tamamını dikkatle oku. Hangi ilan veya bilginin konu edildiğini, eBay'in belirttiği gerekçeyi ve hesabında yapılması istenen işlemi not et. E-postadaki yönlendirmeyi Seller Help sayfasındaki ayrıntılarla birlikte değerlendir; yalnızca başlığa bakarak sorunun kapsamı ya da sonucu hakkında varsayımda bulunma.",
      "Ardından ilandaki konumu, başlık ve açıklamadaki gönderim ifadelerini, siparişe ait takip kaydını yan yana karşılaştır. Fiilî gönderim yeriyle uyuşmayan bir alan varsa doğruladığın bilgiye göre düzelt ve ilgili eBay akışını takip et. Düzeltme yapmak incelemenin nasıl sonuçlanacağını garanti etmez. Sonraki ilanlarda aynı uyuşmazlığın tekrarlanmaması için yayın öncesi konum ve takip kaynağı kontrolünü düzenli iş akışına ekle."
    ], bullets: [
      "E-postayı baştan sona oku; belirtilen ilanı, alanı ve istenen adımı belirle.",
      "Seller Help sayfasındaki ilgili açıklamayı incele ve hesabına özel bildirimleri kontrol et.",
      "İlan konumunu, açıklamadaki ifadeleri ve taşıyıcının takip kaydını karşılaştır.",
      "Doğrulanmış fiilî gönderim bilgisine göre gerekli alanları düzelt ve eBay'in belirttiği süreci izle.",
      "Yeni ilanları yayınlamadan önce aynı konum, açıklama ve gönderi kaydı tutarlılığı kontrolünü yap."
    ] }
  ],
};
