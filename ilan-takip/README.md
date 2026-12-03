# İlan Takip (yalnız admin — siteye kurulmaz)

Sitedeki herkesin yayındaki eBay ilanlarına **sırayla** girip bakar:
- yayında mı, kalkmış mı, eBay mi kaldırmış (kalkınca **hemen** Telegram + bildirim)
- kaç izleyen, kaç satış var (ilgi görmeyenler **her sabah 09:00** Telegram raporunda)

Panelden yeni yüklenen ürünler en geç 30 dakikada listeye eklenir; yeni ilanlara önce bakılır.
Liste döngü hâlinde döner; her ilana **24 saatte en fazla 1 kez** girilir (kontrol aracı —
ilanlara sahte ziyaret yazmasın diye bu sınır kaldırılmaz).

## VDS'e kurulum
1. VDS'teki Chrome'da `chrome://extensions` → sağ üstten **Geliştirici modu** aç.
2. **Paketlenmemiş öğe yükle** → bu `ilan-takip` klasörünü seç.
3. Eklenti simgesine tıkla → panel açılır → **Ayarlar**:
   - Admin eklenti anahtarı (panelde admin hesabının Eklenti sayfasındaki anahtar — sipariş botundakiyle aynı)
   - Telegram bot anahtarı + chat id (bildirimler için)
   - "Takip çalışsın"ı işaretle → **Kaydet** → **Listeyi şimdi çek**.

## VDS'e bağlı değilken de çalışsın
- VDS kiralık bir bilgisayardır, hep açıktır. Uzak masaüstü penceresini **sadece kapat (X)**;
  **"Oturumu kapat / Sign out" DEME** — oturum kapanırsa Chrome da kapanır.
- Chrome ayarı: `chrome://settings/system` → **"Google Chrome kapatıldığında arka plan uygulamalarını
  çalıştırmaya devam et"** açık olsun.
- VDS yeniden başlarsa Chrome kendiliğinden açılsın: `Win + R` → `shell:startup` → açılan klasöre
  Chrome kısayolunu kopyala. (Windows'un otomatik oturum açması da açık olmalı — VDS sağlayıcının
  panelinden ya da `netplwiz` ile.)
- VDS'in **kendisi kapatılırsa** (sağlayıcı panelinden "Stop") hiçbir şey çalışmaz; o yüzden kapatma.
