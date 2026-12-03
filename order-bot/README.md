# Lean Automation — Sipariş Botu (v1.1.0)

VDS'te 7/24 açık Chrome'da çalışan ayrı eklenti. Müşteri panelde **"Siparişi bot versin"** açtıysa:

1. Dakikada bir panelden sıradaki siparişi ister. Sunucu müşterinin cüzdanından provizyon ayırır (Amazon fiyatı + %15 + $1.50 pay + $1 hizmet).
2. Şirket Amazon hesabında alıcı adresini ekler, "Şimdi Al", ödeme sayfasında **adres + toplam** kontrolü yapar. Toplam sınırı aşarsa sipariş VERMEZ, para iade edilir.
3. Sipariş verilince gerçek tutar + $1 kesinleşir, artan iade edilir.
4. 2 saatte bir "Siparişlerim"i okur, takip numarasını panele yollar, panel eBay'e yükler.

"Siparişi ver"e basıldıktan sonra sonuç okunamazsa sipariş **bot_check** olur: iade yok, havuza dönmez (çift alım olmasın). Bir sonraki taramada Amazon'da bulunursa kendiliğinden "verildi"ye geçer.

Kurulum: chrome://extensions → Geliştirici modu → Paketlenmemiş öğe yükle → bu klasör. Anahtar: **admin** hesabının eklenti anahtarı. Şimdilik yalnız amazon.com.

## 1.1.0 — Teslim fotoğrafı
Tarama, botun verdiği ve Amazon'da "teslim edildi" görünen siparişlerin kapı
fotoğrafını da alır. "Paket gelmedi" diyen alıcıya sistem bunu eBay mesajıyla yollar.
