# Otomasyon Sistemi — Oturum Kayıtları

Etsy fotoğraftan ürün metin AI kararı (2026-12-18): Kendi Ürünlerim akışında başlık, açıklama ve 13 etiket OpenAI Vision `gpt-4o-mini` ile üretilir. Sunucu `VITE_OPENAI_API_KEY` veya `OPENAI_API_KEY` kullanır; görsel varyantları SharkAPI üretir. Bu Etsy akışında Anthropic anahtarı gerekmez.
Etsy tüm fiziksel kategorilerde fikirli görsel kararı (2026-12-18): İlk görselde katalog referansı yalnızca ürün türü, işlevi, ölçeği ve uygulanabilir malzemeyi doğrular; dekoratif tasarım, desen, renk ve stil kopyalanmaz. EtsyIdea ile ayrılan özgün fikir ilk prompta eklenir. 2–10. görseller ilk üretilen görseli tek referans alır ve sadece sahne/ışık/açı değişir.

## Codex Etsy — 2026-12-16

### Listflow benzeri 3D fiyat kartları ve kabul edilen fiyatlar (2026-12-17)
- Kullanıcı uygun fiyat taslağını kataloğa yazmamızı ve Listflow kategorilerindeki satış/tedarikçi/ABD kargo/Etsy kesintisi/tahmini kalan düzenini Lean'de göstermemizi istedi. Bu karar aşağıdaki eski "henüz onaylanmadı" notlarının yerine geçer.
- `EtsyCatalogPrice` için `costUsd` ve `shippingUsd` eklendi. Yeni migration yalnız eşleşen 10 3D ürüne USD satış, tedarikçi ve Listflow ABD kargo tahminini yazar. Diğer 120 ürün ve adı verilmeyen 2 USD maliyetli ürün fiyatlandırılmaz. Fiyatlı ürünler aktif, diğerleri pasif kalır. 3D üretim için referans ve ücretli mağaza kapıları ayrıca geçerlidir.
- Katalog kartı referans/üretilen görselleri ve fiyat satırlarını gösterir; fiyatı olmayan üründe referans görsel yine görünür. %15 Etsy satırı Listflow varsayımıdır; yeşil satır "Tahmini kalan" olarak etiketlenir ve ek gerçek Etsy ücretleri/kargo oynaklığı uyarısı bulunur. Admin tedarikçi ve kargo tahminini düzenleyebilir; mağaza satırından yalnız fiyat kaydı maliyetleri silmez.
- Kullanıcı teyit etti: 4'lü bardak altlığının 4 USD tedarikçi maliyeti setin tamamına aittir. Canlı kayıttaki 4 USD doğru kabul edilir.
- Doğrulama: Prisma Client üretimi, şema doğrulaması, uygulama/worker TypeScript kontrolü, 2 fiyat testi dosyasında 4 test ve Next üretim derlemesi geçti. Değişiklik `a8444c8` ile `main` ve çalışma dalına gönderildi. Coolify otomatik dağıtımı ve elle kuyruğa alınan aynı commit dağıtımı `finished`; yeni app konteyneri `healthy`, `/api/healthz` HTTP 200, oturumsuz katalog API'si beklenen HTTP 401. Migration `20261217160000_etsy_catalog_profit_estimates` canlı DB'de tamamlandı. Son canlı sorgu: 130 3D kayıt, 10 fiyatlı/aktif, 120 pasif, 10 maliyet+kargo dolu; fiyatlı 10'un hepsinde referans var. Gerçek ücretli mağaza olmadığı için ürün üretimi veya Etsy'ye ilan yükleme bu değişiklik kapsamında canlı denenmedi.

### 3D ürün satış fiyatı taslakları ve ABD kargosu (2026-12-17)
- Kullanıcı bu fiyatları **öneri/taslak** olarak verdi; onaylı katalog fiyatı sayılmayacak, veritabanına yazılmayacak ve ürünler aktif edilmeyecek. Etsy mağazası Türkiye ödeme hesabı kullanacak; ürünler Türkiye'den ABD'ye gönderilecek ve tedarikçi maliyetlerine kargo dahil değil.
- Kullanıcının taslakları (tedarikçi USD → Etsy satış USD): Kalemlik 6→30; 3D bardak altlığı 4→25 (katalogdaki 4'lü set olup olmadığı teyit edilmeli); figür 10→50; anahtarlık 4→15; telefon tutacağı/standı 5→15; şekerlik 15→60; sabunluk 2,50→13; adı henüz verilmemiş 3D ürün 2→12; çanta 25→90; kulaklık standı 5→25; saksı 3→10.
- Kullanıcı özellikle Listflow kartlarındaki **ürün bazlı kargo ve `Etsy (15.0%)` satırını** esas almamızı istedi. `https://listflow.pro/tr/categories` içinde oturum açıkken 3D Baskı kartları tek tek kontrol edildi. Listflow'un kargo bilgi balonu: “Kargo ücreti 10–15 $'ın üzerine çıkabilir. Burada yazan fiyatlar ülkeye ve ürüne göre değişkenlik gösterebilir.” Dolayısıyla bunlar ABD'ye kesin taşıyıcı teklifi değil, Listflow tahminidir.
- Listflow kargo USD ve kullanıcının taslak satış/maliyetine göre %15 Etsy sonrası kalan USD (`satış × 0,85 − maliyet − Listflow kargo`): Kalemlik kargo 15, kalan **4,50**; 4'lü bardak altlığı kargo 10, kalan **7,25**; figür kargo 11, kalan **21,50**; anahtarlık kargo 10, kalan **−1,25**; telefon standı kargo 10, kalan **−2,25**; şekerlik kargo 9, kalan **27,00**; sabunluk kargo 9, kalan **−0,45**; çanta kargo 10, kalan **41,50**; kulaklık standı kargo 10, kalan **6,25**; saksı kargo 10, kalan **−4,50**. Adı henüz verilmeyen 2→12 USD ürün eşleştirilemediği için Listflow kargosu ve kalan hesaplanmadı.
- Kullanıcı sonradan dört **taslak** Etsy satış fiyatını değiştirdi: anahtarlık $20, telefon standı $25, sabunluk $17, saksı $18. Aynı tedarikçi maliyeti, Listflow kargosu ve %15 Etsy tahminiyle kalan sırasıyla $3,00; $6,25; $2,95; $2,30. Diğer fiyatlar ve hesaplar değişmedi. Bu dört fiyat hâlâ katalog veritabanına girilmedi ve ürünler aktif edilmedi.
- Codex'in **onay bekleyen başlangıç fiyatı önerisi** (2026-12-17, kullanıcı henüz kabul etmedi): Kalemlik $44,90; 4'lü bardak altlığı $36,90; figür $50; anahtarlık $36,90; telefon standı $39,90; şekerlik $60; sabunluk $34,90; çanta $90; kulaklık standı $39,90; saksı $34,90. Yöntem: kullanıcının tedarikçi maliyeti + Listflow ürün kargosu + $5 kargo artış payı; USD ilan/TRY ödeme hesabı için resmî Etsy yaklaşık %17,17 ve $0,20+14 TRY sabit ücret; ürün başına bu senaryoda yaklaşık en az $10 kalan hedefi. Kur için yukarıdaki TCMB 51,2554 TRY/USD gösterge değeri kullanılır. Ücret KDV'si, Offsite Ads, paketleme, ithalat ve iadeler dahil değildir. Bu, pazar talebi doğrulanmış optimal fiyat değildir; katalog/veritabanı değişikliği yapılmadı. Yalnız maliyeti kullanıcı tarafından verilmiş 10 ürüne öneri yapıldı; ismi bilinmeyen $2→$12 ürün ve diğer 3D ürünler için maliyet ve kargo eşleşmesi olmadan fiyat üretilmedi.
- Kullanıcı bu yüksek öneriyi reddetti: Listflow satış fiyatlarına kıyasla ürünlerini **bilinçli olarak daha uygun** tutmak istiyor. Önceki $5 tampon/$10 minimum kalan hedefli öneri geçersiz. Bu tercihle yeniden önerilen **henüz onaylanmamış** taslak: Kalemlik $34,90; 4'lü bardak altlığı $25; figür $50; anahtarlık $24,90; telefon standı $25; şekerlik $60; sabunluk $21,90; çanta $90; kulaklık standı $25; saksı $24,90. Listflow kargo tahminleri ve Türkiye Etsy yaklaşık ücretleriyle, ek kargo tamponu olmadan kalan sırasıyla $7,43; $6,23; $19,94; $6,15; $5,23; $25,22; $6,17; $39,07; $5,23; $7,15. Yalnızca dört üründe küçük artış önerildi; katalog/veritabanı yine değiştirilmedi.
- Listflow'un %15 satırı kendi basitleştirilmiş tahmini; gerçek Türkiye Etsy hesabında ayrı işlem, ödeme işleme, düzenleyici işletim, kur dönüşümü, ilan ücreti, varsa ücret KDV'si ve reklam kesintileri olabilir. Resmî kaynaklar: https://help.etsy.com/hc/en-us/articles/115014483627-What-are-the-Fees-and-Taxes-for-Selling-on-Etsy ; https://help.etsy.com/hc/en-us/articles/115015628847-What-are-Payment-Processing-Fees-for-Selling-on-Etsy ; https://help.etsy.com/hc/en-us/articles/1500011073202-What-is-a-Regulatory-Operating-Fee . Listflow tahmininden çıkan kalan **kesin net kâr değildir**. Gerçek ABD kargo teklifi, paketleme ve diğer maliyetler ayrıca doğrulanmalı.

### Fiyatı olmayan Etsy katalog ürünleri (2026-12-17)
- Kullanıcı fiyatları kendisi daha sonra girecek. Canlı PostgreSQL sorgusunda 130 Etsy katalog kaydı, 0 fiyatlı kayıt, 130 fiyatı olmadığı halde `active=true` kayıt bulundu. Hiçbir ürüne tahmini fiyat yazılmadı.
- `EtsyCatalogPrice.active` varsayılanı `false` yapıldı; migration mevcut kayıtlarda aktifliği pozitif TRY veya USD fiyatına göre yeniden hesaplar ve seçili para biriminde fiyatı bulunmayan mağazaların otomasyonunu durdurur. Admin fiyat kaydedince aktiflik otomatik güncellenir; fiyat kaldırılırsa ilgili mağaza otomasyonu durur.
- Satıcı kataloğunda ürün başına Aktif/Pasif durumu ve kategori aktif sayısı görünür. Üretim kuyruğu, mağazanın para biriminde pozitif fiyat yoksa ürünü reddeder. Mağaza oluşturma açık kalır; fiyat ve manuel paket aktivasyonu üretim için ayrıca gereklidir.
- Yerel TypeScript kontrolü, worker derlemesi, Prisma doğrulaması, 13 Etsy test dosyasında 208 test ve Next üretim derlemesi geçti. Kod `e3019c7` ile `main` ve çalışma dalına gönderildi. Coolify dağıtım 233 `finished`, migration `20261217140000_etsy_catalog_price_activation` başarıyla uygulandı (`migrate` çıkış kodu 0); app `healthy`, `/api/healthz` HTTP 200. Canlı DB son sayım: 130 toplam, 0 fiyatlı, 0 aktif, 130 pasif, 0 yanlış aktif. Fiyatları kullanıcı girecek.

### 3D ürün kataloğu, Listflow referansları ve görsel promptları (2026-12-17)
- Kullanıcı 3D kategorisi için sıralı 130 ürün adı verdi. İsimler `src/lib/etsy/3d-products.ts` içinde tek kaynak olarak tutuluyor; katalog, üretim/SEO promptları ve metin yedeği bu listeden besleniyor. 3D katalog ekranına arama eklendi.
- Kullanıcı referans görselleri Listflow'un `https://listflow.pro/tr/categories` sayfasından indirip Lean sunucusunda kullanmamızı istedi. Oturumsuz HTTP istekleri `/tr/login?redirectedFrom=%2Ftr%2Fcategories` adresine yönleniyor; tarayıcı erişim hostu kullanılamadı. Daha sonra kullanıcı ürün–görsel CSV'sini verdi; 130 bağlantı doğrulandı, örnekler yerel geçici klasöre indirildi ve 2026-12-17'de VPS Etsy medya hacmine aktarıldı. Başka ürünün görseli geçici olarak eşleştirilmedi.
- Ürün başına referans `EtsyCatalogPrice.referenceImage` alanına bağlandı; admin görseli VPS Etsy medya hacmine yükleyebilir. 3D üretimi referans yokken ve fiyat tanımsızken açılmaz. Migration canlıdaki 3D/Anahtarlık seçili **1** mağazanın alt kategori adını `3D anahtarlık` olarak eşledi; kayıt silinmedi. Paket hâlâ `pending`, otomasyon kapalı ve 3D katalog fiyatı 0.
- Mevcut mağaza formu tek alt kategori seçtiriyor. Kullanıcıya 130 ürün arasında otomatik dönüşüm mü, seçilen tek türde üretim mi istediği soruldu; üretim stratejisi kararı bekleniyor. Gerçek SharkAPI ürün üretimi ücretli/aktif mağaza ve satış fiyatı olmadığı için canlı uçtan uca çalıştırılmadı; sahte fiyat veya ödeme onayı girilmedi.
- Kullanıcı `C:\Users\ahmet kadir atlı\Downloads\listflow_3d_gorsel_linkleri.csv` dosyasını verdi: tam 130 satır, sıralama/adlar katalogla eşleşti. 82 ve 130. satırlardaki CDN URL'leri virgül içerdiğinden normal CSV okuması URL'yi kesiyordu; TypeScript içe aktarıcı ilk iki virgülden sonra kalan adresi tam alıyor. `--check` ile 130 farklı ve erişilebilir JPEG/PNG/WebP görseli doğrulandı; toplam 54,0 MB. Örnek 1, 5, 82, 128, 129, 130 görsel olarak açıldı; 82 T-şört baskı fotoğrafı uygulama sürecini gösteriyor, somut 3D baskı nesnesi açık değil. CSV'nin yerel ve VPS SHA256 değeri aynıydı; canlı DB'de 130 3D ürün kaydı ve 130 farklı referans URL'si, USD satış fiyatı girilmiş 0 ürün görüldü. `Kalemlik` medya URL'si HTTP 200 `image/jpeg` döndü.
- Sonraki tarayıcı kontrolünde kullanıcının açık Listflow hesabında `3D Baskı · 130 ürün` görüldü. Kartlarda ayrı `Satış` ve `Üretim` görselleri var; CSV'nin ilk üç görseli Listflow'daki `Satış` görselleriyle eşleşti. Kullanıcı kendi kontrolünde eşleşmeleri aynı bulduğunu bildirdi ve görsel düzeltmesine gerek olmadığını söyledi.
- `scripts/import-etsy-3d-references.ts` kaynak hostlarını sınırlar, 130 adın tam sırasını ve dosya imzalarını doğrular, aynı görselin iki ürüne atanmasını reddeder; `--apply` yalnız worker ortamındaki `ETSY_MEDIA_DIR` ve `DATABASE_URL` ile medya hacmine ve Prisma kataloğuna toplu kaydeder. Yerel `--check` ve canlı worker `--apply` geçti. 12 Etsy test dosyasında 206 test, uygulama ve worker TypeScript kontrolleri, Prisma şema doğrulaması ve Next üretim derlemesi geçti. Kod commit `fcb40ef` ile `main`'e gönderildi, Coolify dağıtım 231 `finished`, migration `Exited (0)`, uygulama `healthy`, sağlık uç noktası HTTP 200.
- Kullanıcı 5/10 görselin her biri için satıcının kendi promptunu girebilmesini, girmek istemediğinde Lean önerilerini kullanmasını istedi; yalnız 3D değil Punch Needle, Crochet ve diğer tüm fiziksel katalog türleri için. `EtsyStore.imagePrompts` ana PostgreSQL'de saklanır; öneriler `src/lib/etsy/image-prompts.ts` ile 3D özel öneri dosyasında üretilir. **Kritik düzeltme:** Müşteri hiç prompt girmese bile mağaza açılırken 10 Lean önerisi hazır kaydedilir; eski mağazada eksikse üretimde tamamlanır, ek 10 görsel seçeneği açılırken 6–10. promptlar otomatik tamamlanır. 5/10 için metin girmek zorunlu değildir. Mağazalarım ekranında her alan düzenlenir; "Lean önerilerini kullan" butonu hazır metinlerle değiştirir. 3D SharkAPI çağrıları her defasında onaylı referansa gider; diğer fiziksel ürünler ilk görselden sonra aynı ürünü koruyarak sahneleri düzenler. Kod canlıya gönderildi; gerçek ücretli mağazada üretim ayrıca doğrulanacak.

### Ürün listesi sayfalama düzeltmesi (2026-12-17)
- `/api/etsy/overview` ürün ve sipariş önizlemelerini ilk 100 kayıtla sınırlıyordu. Satıcı `Ürünlerim` ekranı bu önizleme dizisini tam liste gibi kullandığı için eski ürünler görünmüyor, arama/filtre ilk 100 kaydın dışına çıkmıyor ve ana ekran sayaçları en fazla 100 gösteriyordu.
- Kimlik doğrulamalı `/api/etsy/products` uç noktası eklendi. Prisma sorgusu yalnız oturum sahibinin ürünlerini 24'lük sayfalarda, sabit sırayla ve sunucu tarafında başlık/mağaza adına göre arama ve durum filtresiyle döndürür. İstek parametreleri Zod ile doğrulanır.
- `Ürünlerim` artık bu uç noktadan sayfalı liste çeker; ileri/geri sayfa, toplam sayı, yükleniyor/hata ve yenileme durumları eklendi. Overview özetindeki ürün, kuyruk, yüklenmiş, hatalı ve sipariş sayaçları gerçek veritabanı sayımlarını kullanır. Overview'in 100 kayıtlık dizisi yalnız önizleme için kaldı.
- Kimlik sınırı, arama/filtre/sayfa sorgusu ve geçersiz sayfa için yeni API testleri eklendi. İlgili 5 test, TypeScript kontrolü ve Next üretim derlemesi geçti. Canlıda gerçek Etsy mağazası olmadığı için satıcı oturumunda 100'den fazla gerçek ürünle görsel doğrulama yapılamadı.
- `de16bd0adda7233980c73007a9218e0c9a13f49c` main'e gönderildi; Coolify dağıtım 229 `finished`. Yeni app/worker konteynerleri sağlıklı, `/api/healthz` 200, oturumsuz yeni `/api/etsy/products` 401 döndü. Gerçek mağazayla sayfalı ürün ekranı henüz doğrulanmadı.

### Ödeme sağlayıcısı durumu (2026-12-17)
- Kullanıcının henüz Türkiye'de veya ABD'de şirketi ve Stripe hesabı yok. New Mexico'da LLC açmayı planlıyor; şirketin kurulduğu veya Stripe'ın onay verdiği varsayılmayacak.
- Stripe ile Etsy paket tahsilatı ancak tüzel kişi, gerekli vergi/kimlik ve banka doğrulaması tamamlandıktan sonra canlıya alınabilir. Bugün başlanan taslak Stripe paket/şema değişiklikleri kullanıcının düzeltmesi üzerine tamamen geri alındı; canlı ödeme kodu, anahtar veya tahsilat yok. Mevcut manuel admin aktivasyonu geçerli.
- 30 günlük Etsy paketleri için ödeme akışı kararı şirket ve hesap hazır olunca yeniden ele alınacak. ABD ve Türkiye vergi yükümlülükleri sadece yıllık Stripe vergisine indirgenemez; ABD ve Türkiye uzmanlarıyla teyit edilmeli.

### Paketler, 5/10 görsel ve katalog genişlemesi (2026-12-16, sonraki oturum)
- Kullanıcı Atölye 49,90 USD / 60 ürün / 12 saat, Vitrin 69,90 USD / 120 ürün / 6 saat, Zirve 99,90 USD / 180 ürün / 4 saat fiyatlarını uygun buldu. Her mağaza 30 gün ücretli dönem kullanır. Paket başına ürün hakkı otomatik, elle ve fotoğraftan üretimde ortaktır. Ödeme sağlayıcısı yok; admin aktivasyonu devam eder.
- Her katalog ürününde 5 SharkAPI görseli, adminin açtığı +20 USD / 30 gün seçeneğinde 10 görsel. Fotoğraftan ürün yolunda satıcının orijinal gerçek fotoğrafı toplam görsel sayısına dahildir; buna 4 veya 9 ortam görseli eklenir. Eklentinin üç URL sınırı kaldırıldı.
- `src/lib/etsy/product-prompts.ts` mevcut fiziksel katalogdaki her kategori–alt kategori için ayrı üretim ve SEO yönlendirmesi tutar. Yeni kategori/ürün eklenince katalog, prompt ve admin satış fiyatı birlikte eklenmelidir. Dijital ürün üretimi hâlâ kapalıdır. Pinterest yalnız durdurulmuş eski EtsyFlow kodunda vardır; ana sistemde yoktur, paket özelliği değildir.
- Etsy'nin 2026-10-22 politikası fiziksel ilanda gerçek, düzenlenmemiş ürün fotoğrafı ve her ilan için insan katkısı ister; tamamen bot üretimi ilanları yasaklar. Kaynak: https://www.etsy.com/seller-handbook/article/1522733284810 . Ana katalog hattının AI görselleri tek başına bu gerekliliği karşılamaz. Canlı Etsy yayını uyumluluk ve gerçek mağaza testi olmadan doğrulanmış sayılmamalı.
- Uygulama: `src/lib/etsy/plans.ts` tek fiyat kaynağı; Prisma migration `20261217000000_etsy_packages` ek görsel ve dönem başlangıcını saklar. Admin ücretli aktivasyonda seçilen paket hızını ve 30 günlük bitişi ayarlar. Worker, elle üretim ve fotoğraftan üretim ortak kotayı kontrol eder; satıcı mağaza kartında dönem kullanımını görür. `/fiyatlar`, satıcı mağaza ve admin ekranları aynı fiyatları gösterir. Katalog ürün fiyatı admin tarafından mağaza olmadan da girilebilir; rastgele satış fiyatı atanmadı.
- Doğrulama: Prisma şeması, uygulama ve worker TypeScript kontrolleri, Compose yapılandırması, Next üretim derlemesi ve 47 Etsy testi geçti. Eklenti tekrar derlenip 5/10 görsel listesi ZIP'e alındı. `a58f1009cf88ae714029a4e3d6fb95943d7c640f` main'e gönderildi; Coolify dağıtım 225 `finished`, uygulama/worker sağlıklı, paket migration'ı uygulandı. `/api/healthz` ve indirilen eklenti ZIP'i 200; canlı ZIP yerel paketle SHA256 olarak aynı. `/fiyatlar` üç yeni paket adını ve +20 USD seçeneğini gösteriyor. Canlı ana veritabanında 0 Etsy mağazası ve 0 katalog fiyatı var; bunlar uydurulmadı.
- VPS worker'ında `npm run etsy:preview -- --images=5` başarılı: runId `69bce518-6070-4ca7-86ea-a8cc45d0650b`, Punch Needle/Broş, başlık/açıklama/13 etiket ve SharkAPI ile 5 PNG üretildi. OpenAI 429 nedeniyle katalog metni yedeği kullanıldı. Görsellerin beşi de canlı medya URL'lerinden indirildi ve PNG olarak açıldı. Ana görsel: `https://leanautomation.pro/api/etsy/media/9990cab4-5be4-4dc9-a3bc-435181ab52d0.png`; diğerleri: `29bed8a2-54f6-4c4f-9961-562bc8304c38.png`, `5b8b1dee-2db6-433d-8dbe-dc110e3fd176.png`, `22ff3798-5e2a-4bdb-bdf0-b16ea7427b78.png`, `695de857-a2a2-4421-84a7-d40a81fb456e.png` (aynı medya yolu). Görsellerde motif korunuyor ancak ilk iki kare çok benzer; sahne çeşitliliği ayrıca iyileştirilebilir. Bu yalnız üretim önizlemesidir; mağaza/ilan/ödeme kaydı yaratmadı.
- `npm run etsy:preview -- --images=10` canlı worker'da da başarılı: runId `b31c24fa-34be-450f-88f6-30150c3e3c32`, Punch Needle/Broş, 10 SharkAPI PNG ve 13 etiket. İlk `a29af298-0ef1-49a5-936a-415507d1e065.png` ve son `0b0de213-2b66-4a4d-bb4d-d9d0cd19be57.png` medya URL'si `200 image/png`. Bu deneme de mağaza veya ilan açmadı. İki canlı deneme OpenAI 429 yüzünden yedek metin yolunu kullandı.
- Yedek metnin genel etiketleri Broş kelimesini düşürüyordu. `fallback-copy.ts` ürün promptundaki SEO terimlerini önceleyecek şekilde düzeltildi; Broş için `punch needle brooch` ve `embroidered pins` eklendi. 7 Etsy test dosyasında 66 test, uygulama ve worker TypeScript kontrolleri geçti. `59d7ff8cb6f7f637f0a4454da9873f98f410ce85` main'e gönderildi; Coolify dağıtım 226 `finished`, app ve worker bu sürümde, `/api/healthz` 200.

### Kullanıcı kararı ve sınırlar
- Yalnız Etsy tarafına odaklan. Ana Lean Automation uygulaması ve VPS kullanılacak; ayrı Supabase veya ayrı EtsyFlow JS servisi çalışmayacak.
- Kodun tamamı TypeScript/Next.js/Prisma/PostgreSQL. Eski EtsyFlow kodunun gereken işlevleri ana uygulamaya kopyalanır; eski EtsyFlow verileri otomatik taşınmaz.
- Görsel üretimi SharkAPI ile yapılır. Üretilen ve fotoğraftan ürün görselleri VPS'teki paylaşılan `etsy_media` hacmine yazılır, günlük yedeğe dahil edilir.
- Mağaza açılması ödeme değildir. Admin paketi elle `paid` yapınca üretim açılabilir. Admin fiyatı tanımlanmamış katalog ürünü üretim kuyruğuna girmez.
- Lean Automation içinde henüz gerçek Etsy mağazası yok; bu yüzden ilk örnek mağazasız Punch Needle/Broş önizlemesi olacak. Gerçek Etsy ilanı veya ücretli mağaza varmış gibi kayıt oluşturulmayacak. Dijital üretim sonraki ayrı iştir.
- Bu kararların kısa bağlayıcı özeti `AGENTS.md` içindeki "Etsy kararı" paragrafına da yazıldı.

### Sorun ve bulunan neden
- Kullanıcının ekranında `/api/etsy/overview`, `/api/etsy/shop-orders`, `/api/etsy/extension-key` 500 dönüyor, panel "Etsy verileri alınamadı" gösteriyordu.
- Eski Etsy paneli ayrı EtsyFlow/Supabase altyapısına bağımlıydı. Ana uygulamadaki Etsy verisi artık doğrudan Prisma/PostgreSQL'den okunacak; ayrı servis bağlantısı panelin ön koşulu olmayacak.
- VPS `root@185.170.198.19`, Coolify proje kimliği `m9yn5bl6qmxrl07nuivqfgg1`. İnceleme sırasında eski ayrı `etsyflow-automation` durduruldu. Eski Supabase servis kimliği `e86uojya2pvofykq0uy57i11`; inceleme için geçici açılmıştı, yeni sistem doğrulanınca durdurulmalı. Eski veriler silinmemeli; orada 1 PunchIna mağazası, 46 ürün, 0 sipariş görüldü; kullanıcı bunların taşınmasını istemedi.
- Canlı ana uygulama inceleme anında `3adc285` sürümündeydi. Aşağıdaki değişiklikler bu kayıt yazılırken yerel çalışma ağacındaydı; canlıya çıktığı ayrıca doğrulanmadan "canlıda çalışıyor" denmemeli.

### Uygulanan veri ve API katmanı
- `prisma/schema.prisma`: `User.etsyProfileId` ve yeni `EtsyStore`, `EtsyProduct`, `EtsyCatalogPrice` modelleri eklendi. Migration: `prisma/migrations/20261216000000_etsy_local/migration.sql`.
- Etsy overview, mağaza oluşturma/güncelleme/silme, ürün güncelleme/silme ve katalog fiyatları ana Prisma verisine geçirildi. Yardımcılar: `src/lib/etsy/identity.ts`, `serialize.ts`; `extension-sync.ts`, `route-utils.ts`, `supplier-orders.ts`, `photo-product.ts` yerel veri modeliyle uyumlandı.
- `src/lib/etsyflow.ts` ve `@supabase/supabase-js` kaldırıldı. Mevcut eklenti anahtarı, sipariş ve fotoğraf ürün tabloları ana Prisma şemasında kaldı. Yeni medya route'u `/api/etsy/media/[file]` opaque UUID dosya adlarıyla VPS görsellerini sunar.
- Admin `/api/admin/etsy/stores`, `/stores/[id]`, `/pricing` uçları ve admin Etsy sayfasına mağaza aktivasyonu ile katalog fiyatı bölümü eklendi. Satıcı `/api/etsy/stores/[id]/produce` ile sadece ücretli, aktif mağaza için bir üretim işi başlatabilir.

### Ürün üretimi ve işçi
- `src/lib/etsy/produce-product.ts`: GPT-4o-mini metin/SEO üretimi, SharkAPI ile ana görsel ve iki sahne görseli, içerik doğrulaması, VPS'ye kayıt ve uygun mağazada Prisma ürün kaydı.
- `worker/jobs/etsy-production.ts`, `worker/index.ts`, `worker/scheduler.ts`, `src/lib/queues.ts`: BullMQ üretim kuyruğu ve aktif/ücretli mağazaları periyodik tarama.
- `scripts/test-etsy-product.ts` ve `npm run etsy:preview`: mağazasız Broş örneği üretir; gerçek ürün veya mağaza kaydı açmaz. Referans görsel `public/etsy/references/punch-brooch.jpg`.
- Canlı VPS'de ilk örnek denemesi OpenAI metin çağrısında HTTP 429 ile durdu; SharkAPI çağrısına henüz geçemedi. Bunun için `src/lib/etsy/fallback-copy.ts` eklendi: fiziksel katalogdaki her kategori/alt kategori için hazır İngilizce ürün konsepti, başlık, açıklama ve 13 geçerli etiket üretir. Metin servisi hata verirse worker bu yedeği kullanır; görsel üretimi yine SharkAPI ile yapılır. Önceki başlıklar dikkate alınır; 50 tema/varyant birleşiminden tekrar etmeyen konsept seçilir. `tests/etsy-fallback-copy.test.ts` fiziksel 20 çifti, dijital reddini, 40 ardışık Broş başlığının benzersizliğini ve başlık temizliğini doğruladı (23 test).
- `docker-compose.yml`: `etsy-media-init`, `etsy_media` hacmi ve günlük medya yedek işi eklendi; ayrı EtsyFlow otomasyon servisi çıkarıldı. Hem app hem worker medya hacmine yazabilir; app yazma erişimi fotoğraftan ürün yüklemesi için gereklidir.

### Chrome eklentisi
- Eski eklentinin gerekli Etsy içerik scripti ve popup akışı `etsy-extension/src` altında TypeScript kaynağına kopyalandı; derlenmiş paket `public/etsy-extension` ve indirilebilir `public/etsy-extension.zip`.
- Eklenti yalnız Lean API'ye satıcı anahtarıyla bağlanır. Supabase `config.js`, servis rolü anahtarı veya eski API URL'si pakete alınmadı. Sunucu anahtar özetini saklar. Yeni `/api/etsy/extension/products` ve `/products/[id]` iş alma/durum bildirme uçları eklendi; dakikalık alarm ve online ping var.
- VDS/eklenti rehberi indirilebilir pakete yönlendirildi. Popup'ta dinamik durum metni HTML olarak işlenmeden kaçırılıyor. Gerçek Etsy yüklemesi henüz mağaza ve oturum olmadığı için uçtan uca doğrulanamadı.

### Panel, eklenti düzeltmeleri ve doğrulama
- Etsy satıcı mağaza ekranında ödeme/aktivasyon durumu ve "Şimdi bir ürün üret" eylemi eklendi. Admin ekranında manuel paket aktivasyonu ve fiyat yönetimi var.
- Satıcı panelinin kenar menüsü, ana ekranı ve mağaza ilk kurulum alanı yenilendi. Boş mağazada net başlangıç çağrısı, üç adımlı kurulum, paket/otomasyon durumu, son ürünler, yükleme kuyruğu, tekrar deneme alanı ve eklenti anahtarı mağaza oluşturulduktan sonra gösterilir. Rehberin metni ürün yükleme yeteneğini doğru anlatır.
- Eklenti sonuç kaydı tamamlanmadan `etsyFlowListingData` siliniyordu; bu yüzden sunucuya ürün kimliğiyle durum yazılamayabiliyordu. Temizliği yalnız background başarılı/başarısız bildirimden sonra yapar. 20 dakika yanıtsız kalan iş manuel kontrol gerektiren hata durumuna geçirilir; otomatik yeniden yükleme yapılmaz.
- Sonuç Lean API'sine kaydedilemezse eklenti ürün kimliği ve aktif iş durumunu korur; kurtarma alarmı 20 dakika sonra ürünü manuel kontrol için hatalı duruma geçirir. Alarm otomatik yükleme kapalıyken de çalışır, çünkü elle başlatılan işi de kurtarması gerekir; kapalıyken yeni ürün çekmez.
- Etsy yayınlama düğmesi veya onay penceresi bulunmadığında eklenti artık yanlış başarı bildirmez. Görsel indirme/yükleme başarısızlığı da hata olarak döner. Eski, kullanılmayan Listflow/n8n çağrısı ve eklenti içindeki eski marka metni çıkarıldı.
- Eklenti başarısız durumu Prisma'da `status=error` olur; satıcı tekrar sıraya aldığında `pending` olur. İşlenmekte olan ürünü eşzamanlı değiştirme engellendi. Mağaza otomasyonu veya ödeme kapalıysa eklenti yeni ürün almaz. Elle üretim de açık otomasyon ister.
- Fotoğraftan ürün oluşturma yolu da aynı ücretli/aktif mağaza ve açık otomasyon koşullarını doğrular; bu koşullar yoksa görsel kaydı ve iş kuyruğu açılmaz.
- `npx prisma validate`, uygulama ve worker `tsc --noEmit`, `docker compose config --quiet`, Next üretim derlemesi geçti.
- Beş Etsy test dosyasında 39 test geçti; medya türü doğrulaması için 2 yeni test dahil. Eklenti TypeScript derlemesi ve ZIP üretimi geçti. Son panel ve API değişikliklerinden sonra uygulama/worker TypeScript, Prisma ve Compose kontrolleri, ayrıca Next üretim derlemesi geçti. Canlı Etsy mağazası olmadığından gerçek ilan yüklemesi yine ayrı doğrulama gerektirir.
- İlk commit `58826b1` ve fotoğraftan ürün paket kapısı düzeltmesi `89d7649` main'e gönderildi; ikisinin Coolify dağıtımı tamamlandı. App/worker yeni konteyner, migration uygulandı; `/api/healthz` 200, oturumsuz üç Etsy API'si 401 (500 değil), eklenti ZIP'i ve referans görsel 200. Yeni Etsy tablolarında 0 mağaza/ürün/fiyat var; eski veri taşınmadı. Metin yedeği henüz dağıtılmadı.
- Metin yedeği `805b621` ile main'e gönderildi ve Coolify dağıtımı tamamlandı; app/worker bu sürümü çalıştırıyor. Mağazasız örnek başarıyla üretildi. Eski ayrı Supabase Compose servisi `docker compose stop` ile durduruldu, eski veri/volume silinmedi; çalışan `e86uojya2pvofykq0uy57i11` konteyneri sayısı 0. Ana uygulama ve worker sağlıklı; `/api/healthz` 200, oturumsuz overview 401.
- Sonraki `a223602` sürümü de canlıya dağıtıldı; Broş başlığı düzeltmesi ve panelde mağazasız örnek kaydı eklendi. Son eklenti kurtarma düzeltmesinin dağıtımı ayrıca doğrulanmalıdır.

### Mağazasız gerçek üretim sonucu (2026-12-16)
- Çalıştırma: yeni worker konteynerinde `npm run etsy:preview`, runId `84eb5d05-8100-48fe-b12c-3960aa1fdfe6`. OpenAI metin çağrısı HTTP 429 olduğundan doğrulanmış katalog metni kullanıldı; SharkAPI üç görseli üretti. Lean içinde mağaza, ürün veya ödeme kaydı açılmadı.
- Kategori: Punch Needle / Broş. Başlık: `Coastal Lines Bold punch needle brooch set Set of 4 Embroidered Pins`. Açıklama: `A four-piece punch needle brooch set inspired by coastal lines. Each flat motif follows the same flowing wave shapes in sand, pale blue and deep navy color story, with strong contrast and clearly defined shapes. The group brings texture and color to jackets, bags or gift wrapping, with visible looped yarn details in every piece.`
- 13 etiket: `punch needle`, `yarn embroidery`, `textile gift`, `fiber art`, `coastal style`, `made to order`, `gift idea`, `unique design`, `creative gift`, `colorful gift`, `artisan style`, `small batch`, `thoughtful gift`.
- Ana görsel: `https://leanautomation.pro/api/etsy/media/9a939983-b325-4a56-b690-afdf84a46e28.png`. Sahne 1: `https://leanautomation.pro/api/etsy/media/59c1d353-55d8-46ed-a970-bd20e3446f75.png`. Sahne 2: `https://leanautomation.pro/api/etsy/media/12a2f846-1330-4e47-b77b-7466e540169e.png`. Üçü de `200 image/png` döndü ve görsel olarak aynı dört Broş motifini tutarlı gösteriyor.
- İlk medya yedeği örnekten önce boştu. `/backup.sh` elle yeniden çalıştırıldı; `etsy_media_20261216_145856.tar.gz` içinde üç PNG doğrulandı. Günlük 03:00 cron devam ediyor.
- Örnek başlıktaki çift `set` ifadesi görüldü. Yedek metin şablonunda gelecek Broş başlıkları için `punch needle brooches | Set of 4...` biçimine düzeltildi; bu küçük düzeltmenin dağıtımı ayrıca doğrulanmalı.
- Gerçek Etsy ilan yüklemesi hâlâ doğrulanamadı: Lean içinde gerçek Etsy mağazası/oturumu yok. Eklentinin Chrome/Etsy arayüzü etkileşimi canlı hesapla test edilmeden "tam uçtan uca yayınlandı" denmemeli. Tarayıcı otomasyonu denendi ancak bu oturumda browser access host kullanılamadı. OpenAI 429 devam ediyor; katalog metni yedeği üretimi sürdürüyor.

---

Bu dosya, her oturumda yapılan önemli değişiklikleri ve keşfedilen sorunları kaydeder.
Yeni bir oturum başladığında bu dosya okunmalı ve mevcut durum anlaşılmalı.


---

## 2026-09-01 — Otomatik Yükleme (eBay) Düzeltmeleri

### Sorun
Kullanıcı "Şimdi Çalıştır" butonuna bastığında "Önce oto-yüklemeyi açıp ayarları kaydet" hatası alıyordu —
hafta o sırada otomatik yükleme açıktı.

### Kök Sebep
Run endpoint'inde `autoUploadEnabled` false ise job eklemiyordu. Kullanıcı toggle'ı açmış ama
"Kaydet"e basmamış olabilir (race condition) ya da kaydetme sessizce başarısız olmuş olabilir.

### Yapılan Değişiklikler

#### 1. `src/app/api/auto-upload/run/route.ts`
- **Eski:** `autoUploadEnabled` false ise 400 hatası dönüyordu
- **Yeni:** `autoUploadEnabled` false ise otomatik olarak `true` yapıyor
- **Neden:** "Şimdi Çalıştır" her zaman çalışsın; zaten job'u ekliyor, worker kendi kontrolünü yapıyor

#### 2. `src/lib/auto-upload-schedule.ts`
- **Eski:** `daily`/`weekly` zamanlamalarda SADECE seçilen saatte çalışıyordu
  - `hourMatches && hoursSinceLastRun >= 20`
- **Yeni:** 20+ saat geçmişse herhangi bir saatte çalışır
  - `hoursSinceLastRun >= 20` (saat eşleşmesi aranmıyor)
- **Neden:** Scheduler saatte bir çalışıyor. Eğer seçilen saat kaçırıldıysa (deploy, restart, crash) →
  kullanıcı 24+ saat bekliyordu. Artık catch-up mantığıyla çalışır.

#### 3. `src/app/dashboard/auto-upload/page.tsx`
- **Eklenen:** Sayfanın en üstünde durum banner'ı
  - 🟢 "Otomatik yükleme aktif" (toggle açıksa)
  - 🔴 "Kapalı — açıp Kaydet'e basın" (toggle kapalıysa)
  - Son çalışma bilgisi (tarih + ürün sayısı)
- **Eklenen:** Toggle altında açıklayıcı metin ("✅ Açık — zamanlanmış yükleme aktif")
- **Eklenen:** Geçmiş tablosunda hata mesajları (errorMessage sütunu)
- **Eklenen:** Kaydet butonu toast mesajı iyileştirildi ("Kaydetme başarısız — tekrar deneyin")

#### 4. `worker/jobs/ebay-auto-upload.ts`
- **Eklenen:** Depo boşsa filtre detaylarını errorMessage olarak kaydet
  - "Filtrelere uyan ürün yok (pazar: US, fiyat: $0–$150, son 7 gün)"
- **Değişen:** Boş depo durumunda status "partial" yerine "success" (zaten ürün yok, hata değil)

### Test Sonuçları
- 124 test: ✅ tamamı geçti
- `auto-upload-schedule.test.ts`: ✅ 6/6 test geçti
- TypeScript build: ✅ hata yok

### Deploy
- Commit: `f4b54f8` → `fix: oto-yükleme — "Şimdi Çalıştır" hatası + zamanlama + UI iyileştirmeleri`
- Push: `main` branch'e push edildi
- Coolify otomatik deploy başlattı

### Bilinen Potansiyel Sorun
Depo ürünlerinin filtrelere uymaması → "0 ürün yüklendi"
- `uploadSoldWithinDays` (varsayılan 7): `lastSoldAt` dolu değilse hiçbir ürün uymaz
- `amazonPrice: { not: null }`: Fiyatı olmayan ürünler elenir
- `amazonMarket`: Kullanıcının seçtiği market ile depo ürünleri eşleşmeli
- **Çözüm:** Kullanıcı "Satış Aktivitesi" filtresini "Filtre yok" olarak değiştirebilir

### Takip
- [ ] Deploy sonrası canlı test yapılacak
- [ ] Admin panelinden depo ürün sayısı kontrol edilecek
- [ ] Worker logları kontrol edilecek (`docker logs ebay_worker --tail 50`)

---

## 2026-09-01 — Coolify Deploy Hatası Düzeltmesi

### Sorun
Coolify deploy logu:
```
Deployment failed: Failed to read the Docker Compose file from the repository.
```

### Kök Sebep
1. `docker-compose.yml` yorum satırlarında Türkçe özel karakterler (ş,ı,ğ,ü,öç), emoji'ler ve
   box-drawing karakterleri (`─`, `→`) vardı — bazı Coolify YAML parse'ları bunları hata veriyordu
2. Coolify V2 varsayılan olarak `compose.yaml` arar, `docker-compose.yml` bulamaz

### Yapılan Değişiklikler

#### 1. `compose.yaml` — YENİ DOSYA
- `docker-compose.yml`'in temiz versiyonu (yorumsuz, special karaktersiz)
- Coolify V2'nin varsayılan aradığı dosya adı

#### 2. `docker-compose.yml` — temizlendi
- Yorumlardaki Türkçe karakterler, emoji'ler ve box-drawing karakterleri kaldırıldı
- Yorumlar ASCII-only (İngilizce) olarak yeniden yazıldı
- Docker Compose config ile validate edildi: ✅ VALID

### Test Sonuçları
- `docker compose -f docker-compose.yml config`: ✅ VALID
- `docker compose -f compose.yaml config`: ✅ VALID
- 124 unit test: ✅ tamamı geçti

### Deploy
- Commit: `dcdf4e9` → `fix: add compose.yaml for Coolify V2 + clean docker-compose.yml comments`
- Push: `main` branch'e push edildi
- Coolify otomatik deploy başlattı

### Ders
- Windows'ta `core.autocrlf = true` var, git CRLF/LF dönüşümü yapıyor
- Coolify Linux'ta çalışıyor — dosyalar LF olmalı (git bu zaten normalize ediyor)
- Docker Compose dosyalarında comment'ler mümkün olduğunca ASCII-only olmalı
- ~~Her zaman `compose.yaml` (V2 standardı) da bulundur~~ → **BU DERS YANLIŞ ÇIKTI**,
  ertesi gün geri alındı. Aşağıdaki 2026-09-02 kaydına bak.

---

## 2026-09-02 — Coolify compose düzeltmelerinin DEVAMI (yukarıdaki dersin iptali)

### Yapılan
1. **`compose.yaml` SİLİNDİ** (commit `5ed789d`) — bir gün önce "Coolify V2 `compose.yaml`
   arar" varsayımıyla eklenmişti; gerçekte Coolify bu projede `docker-compose.yml`'i okuyor.
   İki compose dosyası tutmak gereksiz + kafa karıştırıcı.
2. **`ebay_net` özel ağı KALDIRILDI** (commit `881abe5`) — Coolify dokümanı özel ağlara karşı
   uyarıyor: aralıklı kesinti ve deploy sorunlarına yol açıyor. Coolify her stack için kendi
   izole ağını zaten oluşturuyor.

### Güncel known-good compose durumu
- `docker-compose.yml` TEK compose dosyası (`compose.yaml` YOK)
- `networks:` bloğu YOK — Coolify kendi ağını kurar
- `SERVICE_FQDN_APP_3000: "https://leanautomation.pro"` app servisinde DURUYOR (silinmemeli)
- Yorumlar ASCII-only

### Doğrulama
- `https://leanautomation.pro` → **HTTP 200** (2026-09-02 kontrol edildi, site ayakta)

### Kural
Compose'a **ne ikinci bir dosya, ne `networks:` bloğu, ne de elle Traefik etiketi** ekle.
Traefik/ağ yönetimi tamamen Coolify'ın işi.

---

## 2026-09-02 — 10 deploy neden patladı: GitHub + HTTP/1.1 (ÇÖZÜLDÜ)

### Belirti
`Deployment failed: Failed to read the Docker Compose file from the repository`
Her deploy 7-10 saniyede ölüyordu. Site 200 dönüyordu çünkü **eski konteyner ayakta
kalıyor** — "site açık" deploy başarılı demek DEĞİL.

### Yanlış teoriler (ikisi de bu dosyaya yazılmıştı, ikisi de yanlıştı)
1. "compose.yaml silindiği için" → `2046568` ile geri kondu, **yine patladı**
2. "ebay_net ağı / Türkçe yorumlar" → alakasız

**Çürüten kanıt:** son başarılı deploy `f4b54f8`, ilk patlayan `7d2bef4` — ikincisi
SADECE MEMORY.md değiştiren docs commit'i. Compose dosyası birebir aynıydı.

### Gerçek sebep
Coolify klonlarken git'i HTTP/1.1'e zorluyor (`Application.php:1685`, koda gömülü):
`git -c http.version=HTTP/1.1 clone ...`
2026-09-01'de GitHub tarafında bir değişiklik oldu, bu kombinasyon host'ta kimlik
doğrulama istemeye başladı:
`fatal: could not read Username for 'https://github.com'`
HTTP/1.1 olmadan aynı klon sorunsuz çalışıyor.

### Çözüm (VPS'te uygulandı)
```
git config --global http.https://github.com.version HTTP/2
```
URL'e özel git ayarı, komut satırındaki genel ayarı ezer. Coolify'a dokunmaya gerek yok.
Sonuç: deploy 112 `finished`, konteynerler yenilendi, site 200.

### Sonuç
`compose.yaml` gereksizmiş (Coolify `/docker-compose.yml` okuyor, DB'den doğrulandı),
bu commit'te silindi. Tek compose dosyası kaldı.

---

## 2026-12-17 — Etsy mağaza ve prompt çalışma alanı

- `29325bf` ile Etsy mağazalarım ekranı yeniden tasarlandı: mağaza kartı tam genişlikli, üretim durumu ve Chrome eklentisi ayrı panellerde, prompt alanı açık ve yönlendirmeli.
- Her fiziksel ürün için prompt alanları 1–5/1–10 olarak numaralı; satıcı kendi promptunu yazabilir veya `Lean önerilerini doldur` ile hazır önerileri seçebilir.
- Panel, mağazanın otomatik üretim aralığını ve varsa sıradaki kontrol zamanını gösteriyor. Veriler `interval_hours` ve `next_run_at` olarak API’den geliyor.
- Etsy zamanlayıcısı ayrı bir Next.js cron değil: BullMQ `etsy-production` repeatable job’ı worker başlarken her 60 saniyede bir kurulur. Worker `nextRunAt` gelen, `active + paid + automationActive` mağazayı paket aralığına göre üretim kuyruğuna atar (Atölye 12 saat, Vitrin 6 saat, Zirve 4 saat).
- Canlı kontrol: Coolify deployment tamamlandı, `app` ve `worker` sağlıklı, `/api/healthz` HTTP 200.

## 2026-12-18 — Etsy fikir hafızası ve referans görsel zinciri

- `EtsyIdea` global PostgreSQL tablosu eklendi. Üretimden önce fikir ayrılır; `ideaKey` benzersizliği aynı kategori/alt kategoride aynı fikrin başka ürün veya mağazaya gitmesini engeller.
- `EtsyProduct.ideaId` tekil ilişkiyle fikri tek ürüne bağlar. Fikir, SharkAPI çağrısından önce kaydedilir; görsel işi başarısız olsa bile yeniden kullanılmaz.
- 3D katalog görseli yalnızca ilk görselin referansıdır. Sonraki 4/9 görsel, VPS'te saklanan ilk görseli referans alır ve farklı sahne/ışık/açı üretir.
- `Fabrika` Etsy paketi eklendi: 360 ürün / 2 saat / 30 gün / varsayılan 159,90 USD.

Etsy ödeme-kapısı ve karışık yükleme (2026-12-18): Müşteri panelinde manuel
"Üretimi durdur/başlat" kontrolü yoktur. Admin "Ödeme onayla ve mağazayı aç"
dediğinde sunucu `paymentStatus=paid`, `automationActive=true` ve `nextRunAt=now`
yazar; ödeme beklemeye alındığında üretim otomatik durur. Geçici SharkAPI görsel
indirme/5xx hataları yeni client reference ile üç denemeye kadar yeniden denenir;
son hata mağazayı uzun paket aralığı boyunca kilitlemez, beş dakika sonraki cron
kontrolüne bırakır. 3D mağaza seçiminde `__MIXED__` ("Karışık ürün yükle")
seçilebilir; yalnız fiyatı ve onaylı referans görseli hazır alt kategorilerden
her üretimde biri seçilir.

Admin üretim kontrolü (2026-12-18): Kullanıcı mağaza kartındaki tek seferlik
"Şimdi üret" kaldırıldı. Üretim artık yalnız admin Etsy otomasyon panelindeki
"Şimdi üret" düğmesinden kuyruğa alınabilir; ödeme onaylı mağazalar cron ile
otomatik çalışmaya devam eder. Prompt editörü kayda basıldığında hemen kapanır;
istek başarısız olursa düzeltme için yeniden açılır. 10 görsellik `gfgsfg`
mağaza testi 23:05:48–23:12:46 UTC arasında tamamlandı (6 dakika 58 saniye);
10 görselli ürün `pending / waiting` durumunda Chrome eklentisi yüklemesini bekliyor.
Etsy Kendi Ürünlerim mağazası (2026-12-18): Mağaza oluşturma kategorilerine
`Kendi Ürünlerim / Tek fotoğraftan varyant` eklendi. Bu kategori katalog fiyatı veya
otomatik katalog ürünü kullanmaz; müşteri Fotoğraftan üret bölümünden tek fotoğraf
ve kısa açıklama yükler. Paket seçimine göre orijinal fotoğrafla toplam 5 veya 10
görsel hazırlanır ve EtsyProduct olarak Ürünlerim kuyruğuna aktarılır. Aynı mağazaya
yüklenen birden fazla fotoğraf, paket aralığıyla sıraya alınır: Atölye 12 saat,
Vitrin 6 saat, Zirve 4 saat, Fabrika 2 saat. Kendi Ürünlerim mağazaları Etsy katalog
cron'una girmez; ödeme/otomasyon açık olsa bile fotoğraf kuyruğu üzerinden çalışır.

İleride araştırılacak araç: Pinterest paylaşım Chrome eklentisi için Driver.js GitHub
reposu; önce yetki, Pinterest API/oturum modeli ve paylaşım onayı akışı konuşulacak,
henüz entegrasyon yapılmadı.

Etsy yapısal fikir düzeltmesi (2026-12-18): OpenAI ve yerel yedek fikir üretimi
renk/ışık/arka planla sınırlı kalmaz; ürünün formu, pozu, motifi veya geometrisi
değişir. Hayvan/karakter ürünleri çoklu tür ve poz havuzundan seçilir; kullanıcının
oturan kedi, ayakta köpek, yatan ayı örnekleri sabit sıraya dönüştürülmez. Diğer
ürünlerde de ürüne uygun farklı yapısal tasarım aileleri kullanılır. Onaylı
referans yalnızca ürün tipi, işlev ve malzeme doğrulaması içindir.

Etsy sade üretim düzeltmesi (2026-12-19): Kullanıcının tedarikçi üretim riskine
karşı ilk görsel tasarımına ortak üretilebilirlik guard'ı eklendi. OpenAI fikir
promptu ve yerel fallback artık tek parça/az parçalı, kalın, yuvarlak ve geniş
formları seçiyor; ince çıkıntı, küçük detay, karmaşık relief/kesik, yoğun doku,
çoklu süs ve zor geometriyi reddediyor. Bu guard katalog, 3D özel prompt, genel
fiziksel prompt ve görsel üretim zincirinde ortak kullanılıyor.

## 2026-12-19 — Etsy kapsamlı karar ve çalışma günlüğü

Bu bölüm, Etsy tarafında konuşulup kesinleşen tüm kararları ve çalışma notlarını
tek yerde toplar. Yeni karar alınırsa bu bölümün altına tarihli olarak eklenir.

### Altyapı ve sınırlar

- Etsy sistemi ana Lean uygulamasının PostgreSQL/Prisma veritabanını kullanır;
  Supabase veya ayrı bir Etsy JavaScript servisi kullanılmaz. API, worker, cron
  ve otomasyon TypeScript/Next.js + BullMQ üzerinde çalışır; görseller VPS'teki
  ortak Etsy medya hacminde saklanır ve yedeklenir.
- Eski EtsyFlow verisi otomatik taşınmaz. Listflow yalnızca referans görselleri
  eşleştirmek/indirmek için kaynak olarak kullanılır; çalışma anında Listflow'a
  bağlanılmaz.
- Etsy mağazası eklemek ödeme değildir. Üretim kapısı adminin doğruladığı
  `paymentStatus=paid` durumudur. Ödeme onaylanınca `automationActive=true` ve
  `nextRunAt=now` olur; ödeme kapanınca cron üretimi durdurur.
- Müşteri panelindeki manuel “Üretimi durdur/başlat” ve mağaza kartındaki
  “Şimdi üret” kontrolleri kaldırılmıştır. Manuel üretim yalnız admin Etsy
  otomasyon panelindeki düğmeden başlatılır; onaylı mağazalar cron ile devam eder.

### Paketler ve görsel hakkı

- Atölye: 49,90 USD / 30 gün / 60 ürün / 12 saat.
- Vitrin: 69,90 USD / 30 gün / 120 ürün / 6 saat.
- Zirve: 99,90 USD / 30 gün / 180 ürün / 4 saat.
- Fabrika: 159,90 USD / 30 gün / 360 ürün / 2 saat; admin fiyatı değiştirebilir.
- Her ürün varsayılan 5 görseldir. Adminin açtığı ek seçenek +20 USD / 30 gün ile
  toplam 10 görsele çıkar; ürün hakkı 5/10 üretimlerin toplamından düşer.
- Kullanıcı her görsel promptunu kendisi yazabilir. Yazmak istemezse
  “Lean önerilerini kullan” ile hazır promptlar seçilir; hiçbir alanı boş bırakmak
  üretimi engellemez. 5 görsel için 1–5, 10 görsel için 1–10 öneri hazırdır.
- Prompt kaydedilince editör kapanır; istek başarısız olursa düzeltme için açık kalır.

### Katalog, fiyat ve referans kuralları

- 130 adet 3D ürün adı `src/lib/etsy/3d-products.ts` içindeki tek kaynakta
  tutulur. Listflow CSV görselleri ürün adıyla birebir eşleştirilir, VPS'ye
  indirilir ve başka bir ürün için yeniden kullanılmaz.
- TRY veya USD satış fiyatı olmayan katalog ürünü pasiftir; fiyat kaydedilince
  otomatik aktif olur, fiyat kaldırılınca ilgili para birimindeki otomasyon durur.
- 3D üretim için satış fiyatı ve onaylı referans görseli birlikte zorunludur.
  `__MIXED__` seçilirse yalnız fiyatı ve referansı hazır alt kategorilerden her
  üretimde biri seçilir.
- Başlangıçta fiyatı tanımlanan 10 ürün: kalemlik, 4'lü bardak altlığı, figür,
  anahtarlık, telefon standı, şekerlik, sabunluk, çanta, kulaklık standı ve saksı.
  Diğer ürünler fiyat girilene kadar pasiftir; katalog kartlarında tedarikçi,
  ABD kargosu ve tahmini bakiye gösterimi kaba tahmindir, kesin net kâr değildir.

### Fikir hafızası ve görsel üretim zinciri

- Üretimden önce PostgreSQL `EtsyIdea` kaydı benzersiz `ideaKey` ile ayrılır;
  aynı kategori/alt kategori fikri ikinci kez üretilmez veya başka mağazaya
  atanmaz. Üretim ürün oluşmadan hata verirse (ör. SharkAPI) fikir serbest
  bırakılır (silinir), özgün hata aynen fırlatılır (2026-12-20, kullanıcı onayladı).
- Fikir kaynağı sırası: Radar (`/api/etsy/concept`) → OpenAI → sabit liste
  (`fallbackEtsyConcept`). USD mağazada hazır liste kapalı: Radar ve OpenAI
  başarısızsa üretim hata verir, worker 30 dk sonra yeniden dener (2026-12-20,
  kullanıcı kararı). Radar için `RADAR_API_URL` + `RADAR_APP_PASSWORD` gerekir.
- `EtsyProduct.ideaId` ürünü fikrine bağlar. İlk görselde katalog referansı
  yalnız ürün türü, işlevi, yaklaşık ölçeği ve uygulanabilir malzemeyi doğrular;
  dekor, desen, renk ve stil kopyalanmaz. Global fikir ilk prompta tasarım olarak
  eklenir.
- İlk görsel VPS'ye kaydedildikten sonra 2–5/10. görseller yalnızca ilk üretilen
  görseli referans alır; katalog referansı her görselde tekrar kullanılmaz.
- Fikir yalnız renk/ışık/arka plan değiştiremez; ürünün görünür formu, pozu,
  motifi veya geometrisi de değişmelidir. Hayvan/karakter örnekleri havuzdan
  döner, kullanıcının verdiği oturan kedi/ayakta köpek/yatan ayı örnekleri sabit
  şablon değildir.
- İlk görsel sade ve tedarikçi dostudur: tek veya az parça, kalın/yuvarlak,
  geniş okunabilir şekiller. İnce çıkıntı, küçük kesik, yoğun kabartma, çoklu
  süs, derin undercut ve zor baskı/kalıp geometrisi yasaktır.
- Başlık, açıklama ve 13 Etsy etiketi fotoğraftan ürün akışında OpenAI Vision
  `gpt-4o-mini` ile üretilir; `VITE_OPENAI_API_KEY` veya `OPENAI_API_KEY` okunur.
  Anthropic kullanılmaz. Görsel üretimi SharkAPI'dir; OpenAI kota/ağ hatasında
  doğrulanmış yerel metin şablonu kullanılır, görsel hattı yine SharkAPI'dir.

### Kendi Ürünlerim ve eklentiler

- Mağaza oluşturma kategorilerinde `Kendi Ürünlerim / Tek fotoğraftan varyant`
  modu vardır. Kullanıcı tek gerçek fotoğraf ve kısa açıklama yükler; sistem
  orijinal fotoğrafı koruyarak pakete göre 5 veya 10 görsel üretir ve ürünü
  `Ürünlerim` kuyruğuna aktarır. Bu mod katalog fiyatı/referansı ve 3D cron'unu
  kullanmaz; fotoğraf yüklemeleri paket saat aralığıyla sıraya alınır.
- Chrome eklentisi ürünleri Lean API'ye, satıcıya verilen ve sunucuda özeti
  tutulan eklenti anahtarıyla gönderir. Pinterest paylaşım eklentisi henüz
  yapılmadı; önce Pinterest API/oturum, yetki ve paylaşım onayı konuşulacak.
  Driver.js GitHub reposu bu onboarding akışı için ileride araştırılacak.

### Son test ve operasyon notları

- `gfgsfg` mağazasında 10 görsel testi tamamlandı; ürün `pending/waiting`
  durumunda Chrome eklentisi yüklemesini bekledi.
- Son manuel üretim denemesinde job `3402` aktif kuyruğa girdi; SharkAPI ağ
  hatası (`fetch failed`) nedeniyle ilk deneme başarısız oldu ve yeni client
  reference ile retry kuyruğa alındı. Ürün oluşmadan önceki anlık durum budur;
  bu kayıt üretim sonucunun başarı garantisi değildir.
- Geçici SharkAPI indirme/5xx hatalarında en fazla üç deneme yapılır; son hata
  mağazayı uzun süre kilitlemeden beş dakika sonraki cron kontrolüne bırakılır.
- Pinterest otomasyonu, canlı ödeme sağlayıcısı ve otomatik tahsilat henüz
  uygulanmış değildir; admin manuel ödeme onayı geçerli çalışma modelidir.
