# Lean Automation — Sipariş Botu (v1.3.0)

VDS'te 7/24 açık Chrome'da çalışan ayrı eklenti. Müşteri panelde **"Siparişi bot versin"** açtıysa:

1. Dakikada bir panelden sıradaki siparişi ister. Sunucu müşterinin cüzdanından provizyon ayırır (Amazon fiyatı + %15 + $1.50 pay + $1 hizmet).
2. Şirket Amazon hesabında alıcı adresini ekler, "Şimdi Al", ödeme sayfasında **adres + toplam** kontrolü yapar. Toplam sınırı aşarsa sipariş VERMEZ, para iade edilir.
3. Sipariş verilince gerçek tutar + $1 kesinleşir, artan iade edilir.
4. 2 saatte bir "Siparişlerim"i okur, takip numarasını panele yollar, panel eBay'e yükler.

"Siparişi ver"e basıldıktan sonra sonuç okunamazsa sipariş **bot_check** olur: iade yok, havuza dönmez (çift alım olmasın). Bir sonraki taramada Amazon'da bulunursa kendiliğinden "verildi"ye geçer.

Kurulum: chrome://extensions → Geliştirici modu → Paketlenmemiş öğe yükle → bu klasör. Anahtar: **admin** hesabının eklenti anahtarı. Her bot tek ülkeye bakar (popup'ta US/UK seçilir); iki ülke için iki VDS kur.

## 1.3.0 — Ülkeye göre bot (US botu + UK botu) ve satın alma öncesi korumalar
- **Ülke:** her bot TEK Amazon'a bakar. Popup'ta "Bu Chrome hangi Amazon hesabı?" (amazon.com US / amazon.co.uk UK)
  seçilir; varsayılan boş, seçilmeden bot hiçbir şey yapmaz (nabız bile). İki ülke = iki VDS/Chrome.
  Panel siparişi ürünün ülkesine göre doğru bota verir; başka ülkenin görevi gelirse Amazon açılmaz.
  Sipariş sürerken ülke değiştirilemez. Tarama ve kayıp avı yalnız kendi ülkesinde.
- **Yanlış ürün:** ürün sayfasındaki gerçek ASIN siparişteki ile aynı olmalı; yalnız ikinci el teklif varsa alınmaz.
- **Adet:** adet seçici gerçekten "1" olmalı.
- **Adres:** ödeme sayfasında TAM posta kodu karşılaştırılır (UK tüm postcode, US 5 hane).
- **Para birimi:** ödeme toplamının simgesi görev para birimiyle uyuşmalı ($↔USD, £↔GBP), yoksa sipariş verilmez.
- **Çift çalışma:** ödeme sayfasında yalnız bir kopya devam eder (arka planda tek seferlik kilit).
- **Belirsizlik:** "Siparişi ver"e basıldıktan sonra hata "kesin" gelse bile belirsiz sayılır (iade + tekrar deneme yok);
  basmadan önce görev kaydı yazılamazsa basılmaz.

## 1.1.0 — Teslim fotoğrafı
Tarama, botun verdiği ve Amazon'da "teslim edildi" görünen siparişlerin kapı
fotoğrafını da alır. "Paket gelmedi" diyen alıcıya sistem bunu eBay mesajıyla yollar.

## 1.2.0 — Auto order v2 (önce gör, sonra çek) + UK + posta kodu + kayıp avı
- **Para:** sipariş alınırken para çekilmez. Bot ödeme sayfasında **gerçek toplamı** panele bildirir;
  panel kurala göre parayı o an cüzdandan çeker, izin verirse bot "Siparişi ver"e basar.
  - toplam ≤ sınır (fiyat × 1.15 + 1.50) → müşteri gerçek toplamı + $1 öder
  - toplam sınırın %30'undan fazla üstünde → bot vermez, sipariş **Kaptan Paneli**'ne düşer (Telegram)
  - arada: ürüne 24 saatten uzun bakılmamışsa farkı Lean öder; yakın zamanda bakılmışsa müşteri öder
- **UK:** amazon.co.uk da var. VDS Chrome'unda iki hesap da açık olmalı (amazon.com + amazon.co.uk).
- **Posta kodu:** ürün "stokta yok / gönderilemiyor" derse bot "Deliver to"ya panelde kayıtlı listeden
  sıradaki posta kodunu girer ve tekrar bakar (Kaptan Paneli › Ayarlar).
- **CAPTCHA:** bot dokunmaz. Görülürse görev durur, Kaptan'a haber gider; VDS'e bağlanıp elle çözülür.
- **Kayıp sipariş avı:** günde bir, takibi 3 günü geçen siparişlerin Amazon detay sayfası tek tek açılır.
- **Nabız:** bot her dakika panele haber verir; 15 dk ses gelmezse "bot durdu" uyarısı gider.
