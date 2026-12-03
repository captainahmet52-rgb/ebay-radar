# Lean Automation — Amazon ASIN Grabber (v0.4.0)

Amazon'da kârlı ürünleri **filtrele** ve **ASIN'leri topla**. Tek tık kopyala → Lean Automation
panelinde "Toplu ASIN" ile yapıştır. **Sadece ASIN toplar — başka hiçbir şey yapmaz.**
eBay/Amazon otomasyonu, otomatik form doldurma, sahte tıklama vb. YOKTUR.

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
