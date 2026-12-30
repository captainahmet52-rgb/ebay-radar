# Lean Automation — ASIN Grabber + Kendin Gönder (v0.9.2)

Amazon'da kârlı ürünleri **filtrele** ve **ASIN'leri topla**. Tek tık kopyala → Lean Automation
panelinde "Toplu ASIN" ile yapıştır. Ayrıca **Oto Sipariş** (eBay siparişini kendi Amazon
hesabınla verme) ve **otomatik takip** (Amazon takip no → eBay) yapar — aşağıdaki bölümler.

## Nasıl çalışır
### Arama sayfasında (çoklu ürün)
1. Amazon'da bir **arama** yap (örn. `amazon.com/s?k=...`).
2. Sayfanın sağında **yüzen panel** açılır; ürün görsellerinin köşesinde **mor onay kutuları** çıkar.
3. Tek tek işaretle **veya** panelden **"Tümünü Seç"** ile sayfadaki tümünü (filtre varsa filtreye uyanları) seç.
4. **"Kopyala"** → ASIN listesi panoya kopyalanır.
5. Lean Automation paneline → "Toplu ASIN" → yapıştır → toplu içeri al.

### Tekli ürün sayfasında (`/dp/ASIN`)
Ürün detay sayfasında "kart" yapısı olmadığı için köşe checkbox'ı çıkmaz — bunun yerine panelin
üstünde **"Bu ürün: ASIN"** kutusu belirir, yanındaki **"Listeye Ekle"** butonuyla o tek ürünü
listeye eklersin (tekrar tıklayınca "Listeden Çıkar" olur).

## Panel kontrolleri
- **Tümünü Seç / Seçimi Kaldır / Kopyala / Listeyi Temizle**
- **Filtreler** (yalnız "Tümünü Seç" için): Min/Max Fiyat, Min Yorum, Min Puan, Teslimat (gün), Sadece Prime
  - Filtre varsa "Tümünü Seç" sayfadaki **tüm** ürünleri değil, **sadece kritere uyanları** işaretler.
  - Teslimat (gün) en iyi-çaba okunur (kart tarihi okunamazsa o ürün elenmez).
- Panel **sürüklenebilir**; ✕ ile kapatılır, sağdaki **LA** butonuyla tekrar açılır. Seçimler kalıcıdır.

## Kurulum (Load unpacked)
1. Chrome'da `chrome://extensions` aç → **Geliştirici modu** aç.
2. **"Paketlenmemiş öğe yükle"** → bu `extension/` klasörünü seç.
3. Çubuğa LA simgesi eklenir; Amazon'a gidince panel otomatik açılır.

## Notlar
- Manifest V3, izin: **storage** (sadece seçili ASIN'leri saklamak için). eBay izni/host'u yoktur.
- Tüm kod açık ve okunur (minified değil): `content/amazon.js`, `content/amazon.css`, `popup/`, `background.js`.

## Oto Sipariş (0.5.0)

1. Panel → Eklenti → **Anahtar oluştur** → eklentide **Ayarlar** sekmesine yapıştır, Kaydet.
2. **Oto Sipariş** sekmesi eBay siparişlerini listeler. **Siparişi ver** → Amazon'da
   (kendi hesabın) alıcı adresi eklenir ve varsayılan yapılır → ürün "Şimdi Al" →
   ödeme sayfasında alıcı adı + posta kodu doğrulanır.
   - "Son onayı otomatik ver" kapalıysa son tıklamayı sen yaparsın (önerilen).
3. Sipariş numarası panele yazılır; sipariş admin havuzundan çıkar (çift alım olmaz).
4. Kargoya verilince **Takipleri çek** → takip numarası okunur ve eBay'e yüklenir.

Anahtar yalnız `chrome.storage.local`'da durur; panel çağrıları yalnız arka plan
service worker'ından yapılır.

## 0.7.0 — Teslim fotoğrafı
Taramada Amazon'da "teslim edildi" görünen siparişin takip sayfası açılır, kargocunun
kapıda çektiği fotoğraf bulunup panele kaydedilir. Alıcı eBay'den "paket gelmedi"
yazarsa sistem bu fotoğrafı alıcıya eBay mesajıyla kendiliğinden gönderir.

## 0.6.0 — Otomatik takip + yeni satış bildirimi

- **Yeni satış:** 15 dakikada bir panel kontrol edilir; yeni eBay siparişi masaüstü bildirimi olarak gelir. Bildirime tıkla → sipariş Amazon'da hazırlanır. Ayarlarda **"Yeni siparişi kendiliğinden hazırla"** açıksa tıklamaya da gerek kalmaz (arka plan sekmesinde, sırayla).
- **Otomatik takip:** 6 saatte bir Amazon "Siparişlerim" sayfası soldaki **sabit sekmede** okunur, sunucu eBay siparişleriyle eşleştirir (ASIN + alıcı adı + posta kodu; şüpheliyse bağlamaz). Elle verdiğin siparişler de yakalanır ve admin havuzundan çıkar. Takip sayfaları arka planda açılıp kapanır, numara eBay'e yüklenir. Beklemek istemezsen **Şimdi tara**.
- **Kilit:** son onayda unutulan sipariş sekmesi 20 dk sonra eklentiyi kilitlemez (panelde sipariş "veriliyor" kalır; çift alım olmasın diye "başarısız" yazılmaz).
- Siparişler **sırayla** verilir: alıcı adresi Amazon'da varsayılan yapıldığı için aynı anda iki sipariş adresleri karıştırabilir.
- Yeni izinler: alarms (zamanlayıcı), notifications (bildirim), scripting (Siparişlerim / takip sayfasını okuma).

## 0.9.1 — Ödeme sayfası hatırlatması
- Son onaydan önce şerit hatırlatır: hediye notu **yalnız ücretsizse** açılır ("From" = eBay mağaza adı), USD ve en hızlı kargo seçilir.
- Amazon TBA kodu artık eBay'e kendiliğinden gitmez; panelde "Aquiline numarasını gir" yazar.

## 0.9.2 — TBA takip yenileme
Amazon kargosu (TBA) takip sayfası Lean'e gönderilir.
Aquiline numarası alınıp eBay'e kendiliğinden yüklenir.
Teslim olana kadar günde 1-2 kez güncellenir.

## 0.9.0 — Amazon hesabı ve ödenen tutar

- Tarama sipariş kartındaki "Total" tutarını okur.
- Ayarlar: "Bu Chrome'daki Amazon hesabının adı" (boşsa hesap bilgisi gönderilmez).

## 0.8.0 — Kendin Gönder + kilit + kayıp sipariş avı

- "Oto Sipariş" sekmesinin adı artık **Kendin Gönder** (sipariş senin Amazon hesabından gider).
- Panelde **"Siparişi Lean göndersin"** açıksa sekmede **🔒 Lean gönderecek** yazar, "Siparişi ver"
  düğmesi çıkmaz, yeni satış bildirimi ve oto başlat çalışmaz. Kendin göndermek istersen panelden kapat.
- **Kayıp siparişleri ara:** günde bir (ve istersen düğmeyle) takibi 3 günü geçmiş siparişlerin
  Amazon sipariş detay sayfası tek tek açılır. Takip bulunursa eBay'e yüklenir; sipariş Amazon'da
  yoksa / iptalse sana ve Lean'e Telegram'dan acil uyarı gider.
- Amazon doğrulama (CAPTCHA) çıkarsa eklenti ona dokunmaz, aramayı durdurur; sen geçip tekrar denersin.
