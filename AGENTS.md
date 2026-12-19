eBay–Amazon Otomasyon Sistemi — Proje Planı

Etsy Kendi Ürünlerim AI sağlayıcı kararı (2026-12-18): Fotoğraftan ürün akışında başlık, açıklama ve 13 Etsy etiketi OpenAI Vision `gpt-4o-mini` ile üretilir. Sunucu `VITE_OPENAI_API_KEY` (veya `OPENAI_API_KEY`) kullanır; görsel varyantları SharkAPI üretir. Bu Etsy akışı için Anthropic anahtarı gerekmez.
Etsy fikirli ilk görsel kararı (2026-12-18): Tüm fiziksel kategorilerde onaylı referans yalnızca ürün türü, işlev, yaklaşık ölçek ve uygulanabilir malzemeyi doğrular. Referansın dekoru, deseni, renkleri veya stili ilk görselde kopyalanmaz; global hafızaya ayrılan fikir ilk görsel promptuna tasarım olarak eklenir. Sonraki görseller yalnızca ilk üretilen görseli referans alır ve ürün kimliğini korur.

Bu dosya projenin tek referans kaynağıdır. Codex her oturumda bunu
okumalı ve buradaki kararlara uymalıdır. Yeni bir karar alındığında bu
dosya güncellenir.


0. DİL KİLİDİ — EN ÖNEMLİ KURAL (asla ihlal etme)
Bu proje %100 TypeScript'tir. Python / FastAPI / SQLAlchemy KESİNLİKLE YASAK.

Backend, API, worker, scriptler → hepsi TypeScript (Node.js çalışma zamanı).
Web + API → Next.js 15 (App Router). ORM → Prisma. Auth → NextAuth.
Eğer projede .py dosyası, requirements.txt, asyncpg, uvicorn, fastapi,
alembic veya herhangi bir Python izi görürsen: bunlar yanlıştır, sil ve
TypeScript karşılığıyla yeniden kur.
Token şifreleme Python Fernet ile değil, Node'un yerleşik crypto modülüyle yapılır.
Yeni dosya açarken dilden emin değilsen: cevap her zaman TypeScript.


1. Sistem nedir?
Çok kiracılı (multi-tenant) bir Amazon → eBay otomasyon SaaS'ı.
Kullanıcılar kendi eBay mağazalarını sisteme bağlar; sistem Amazon ürünlerini
otomatik bulur, listeler ve fiyat/stok değişimlerini sürekli takip ederek günceller.
Akış (boru hattı):

NOT: eBay ürün radarı (mağaza takibi + otomatik ürün bulma) 2026-07-05'te
KALDIRILDI — proje sahibi kararı. Depo artık radar ile DEĞİL; toplu ASIN
yükleme, ASIN Grabber eklentisi ve ilan içe aktarma ile doldurulur.
Depo — ürünleri veritabanında biriktirir (ASIN bazlı)
Veri kaynağı — Amazon fiyat + stok verisini çeker
Fiyat + stok motoru (repricer) — eBay fiyatını hesaplar, otomatik ayarlar
eBay listeleme — kullanıcı mağazalarına listeler/günceller
Sipariş-anı kontrol — satış anında veriyi canlı doğrular


2. Teknoloji yığını (stack)

Stack, mevcut Codex agent'larına göre sabitlendi. Agent'lar
(back " 128Aend-doctor, builder, ui-agent) Next.js + Prisma + NextAuth varsayıyor;
proje de bunu kullanır ki agent'lar kutudan çıktığı gibi çalışsın.

KatmanSeçimNotTam yığınNext.js 15 (App Router) + TypeScriptWeb + API + panel tek projede. Yapı src/ altındaORM / DBPrisma + PostgreSQLŞema prisma/schema.prisma, client src/lib/prisma.tsKimlikNextAuthauthOptions her zaman @/lib/auth'tan. Roller: seller / adminAuth yardımcılarısrc/lib/api-helpers.tsrequireAuth, requireSeller, requireAdminİş kuyruğuRedis + BullMQTarama + repricer; ayrı worker process (Next.js dışında)FrontendReact 19 + Tailwind v4 + shadcn/uiMüşteri paneliReverse proxynginx veya Caddy + SSLAmazon verisiHazır e-ticaret scraper APIDIY scraper KURMA. Ucuz, erişilebilir API (örn. ScrapingBee)eBay entegrasyonueBay Sell / Inventory APIOAuth ile kullanıcı mağazası bağlamaBarındırmaTek VPS (Hetzner/DigitalOcean ~20–40$/ay)Next.js + worker + Redis + Postgres burada
Cron/worker notu: Repricer ve tarama, Next.js request handler'ı içinde değil,
ayrı bir BullMQ worker process'inde çalışır (aynı repo, aynı Prisma client).
Korumalı cron route'ları Authorization: Bearer ${CRON_SECRET} ile kontrol edilir.
Önemli mimari kararı: Scraping işini KENDİMİZ yapmıyoruz. Residential proxy +
anti-bot + parser bakımı çok pahalı ve kırılgan. Bunun yerine hazır bir e-ticaret
scraper API'si kullanıyoruz — proxy/CAPTCHA/parser işini onlar hallediyor, biz ASIN
verip JSON alıyoruz. Oxylabs pahalı olduğu için tercih edilmez; e-ticarete özel
ucuz API'ler (Decodo vb.) seçilir.

2b. Skills (yetenekler) — .Codex/skills/
Bu skill'ler .Codex/skills/ klasöründe dosya olarak durur (içerikleri bu
dosyaya kopyalanmaz; gerektiğinde yüklenirler). Önemli: subagent'lar skill'leri
otomatik bulmaz — her skill, kullanacak agent'ın skills: frontmatter alanında
açıkça bildirilmiştir.
SkillNe işe yararBağlı agentapi-designAPI route, server action, Zod doğrulama, hata/yanıt şekli kurallarıbuilder, backend-doctorfrontend-designProje tasarım token'ları: renk, boşluk, tipografi, bileşen kurallarıui-agentsenior-frontendReact/Next/TS bileşen üretimi, performans, bundle analiziui-agentui-ux-pro-max50+ stil, 161 renk paleti, 57 font eşleşmesi, 99 UX kuralıui-agentvercel-composition-patternsReact kompozisyon: compound component, render props, React 19ui-agentvercel-react-best-practicesVercel'in 70 React/Next performans kuralı (inceleme için)reviewerweb-design-guidelinesUI/erişilebilirlik/UX uyumluluk denetimireviewerframer-motion-reactFramer Motion + React: AnimatePresence, motion, SSRui-agentframer-motion-gesturesSürükle, tap, hover, dokunma animasyonları(gerekince ui-agent'a ekle)framer-motion-layoutlayoutId, paylaşılan layout geçişleri, AnimatePresence(gerekince ui-agent'a ekle)framer-motion-scrollScroll'a bağlı animasyon, parallax, ilerleme göstergesi(gerekince ui-agent'a ekle)framer-motion-variantsOrkestralı/staggered animasyon, variant state machine(gerekince ui-agent'a ekle)
Kurulum: skills/ klasörünün tamamını projenin köküne .Codex/skills/
olarak kopyala. Yapı şöyle olmalı:
.Codex/
├── agents/      ← 7 agent .md dosyası
└── skills/
    ├── api-design/SKILL.md
    ├── frontend-design/SKILL.md
    ├── senior-frontend/ (SKILL.md + scripts/ + references/)
    ├── ui-ux-pro-max/SKILL.md
    ├── vercel-composition-patterns/ (SKILL.md + rules/)
    ├── vercel-react-best-practices/ (SKILL.md + rules/)
    ├── web-design-guidelines/SKILL.md
    └── framer-motion-*/SKILL.md  (5 adet)
Context notu: Bir agent'a ne kadar çok skill bağlarsan, o agent her
çalıştığında o kadar çok bağlam yüklenir. ui-agent'a 5 skill bağlı; yavaşlık
hissedersen az kullandıklarını frontmatter'dan çıkar. 4 ekstra framer-motion
skill'i sadece o tür animasyon yapacağın agent'a, gerektiğinde eklenir.

3. Fiyatlandırma kuralları (repricer'ın beyni)
Hedef: Tüm maliyetler düşüldükten sonra satışın net %20'si kâr kalmalı.
Formül:
eBay_fiyatı = (amazon_maliyeti + sabit_ücret) / (1 - komisyon_oranı - 0.20)

sabit_ücret = eBay sipariş başına ücret: 0.40$ (10$ üstü), 0.30$ (10$ altı)
komisyon_oranı = eBay final value fee. Kategoriye göre değişir.
Varsayılan ~0.136 (%13.6); bazı kategoriler %6.7–%15.3 arası. Sabit yazma,
ürün kategorisinden çek.

Örnek: Amazon 100$ → eBay fiyatı = (100 + 0.40) / (1 − 0.136 − 0.20)
= 100.40 / 0.664 = ~151$ → net kâr ~30$ (satışın %20'si).
Koruma kuralları:

Taban (floor): Hesaplanan fiyat belirlenen tabanın altındaysa listeleme.
Otomatik takip: Amazon fiyatı artar/azalırsa eBay fiyatı otomatik
yeniden hesaplanır (her iki yönde, kullanıcıya sormadan).
Aşırı zıplama freni: Amazon fiyatı tek taramada %50'den fazla artarsa,
güncelleme yapma — listeyi kısa süre otomatik duraklat, sonraki tarama
fiyatı doğrularsa yeni fiyattan otomatik geri aç. (Kullanıcıya sorma.)

Uluslararası / çapraz pazar maliyetleri (2026-07-07, src/lib/cross-market.ts):
Kullanıcının yazdığı kâr marjı HER ZAMAN tüm maliyetler düşüldükten sonraki
NET kârdır — çapraz pazarda (Amazon UK/DE → eBay US gibi) gizli maliyet
unutulursa gerçek marj yazılandan düşük çıkar, bu KABUL EDİLEMEZ.
Formüle 3 ek maliyet eklendi (User tablosunda kullanıcı bazlı ayarlanabilir):
- eBay uluslararası işlem ücreti: alıcı ülkesi satıcı kayıt ülkesinden
  farklıysa satış toplamının %'si. Varsayılan %1.55 (TR kayıt → "Rest of
  World"). Her satışta uygulanır (TR satıcı çoğunlukla yabancıya satıyor).
- eBay kur çevrim ücreti: ilan para birimi ≠ payout (USD) ise +%3 (TR).
  Sadece USD-dışı eBay pazarında (UK/DE) uygulanır, US'te yok.
  Kaynak: ebay.com/help "International fees for eBay global sellers" (2026-07 doğrulandı).
- Çapraz kaynak tamponu: Amazon pazarı ≠ eBay pazarı ülkesi iken devreye
  girer — kullanıcı ayarlanabilir yüzde (gümrük/ithalat) + sabit tutar
  (Amazon uluslararası kargo, kaynak para biriminde). Varsayılan 0 — kullanıcı
  kendi gerçek masrafına göre panelden (Oto-Yükleme → Uluslararası Maliyetler) girer.
Minimum ürün fiyatı: Çok ucuz ürünlerde sabit ücret marjı yer. Ürün
eklemede bir alt eşik uygula (örn. 15$ altını alma).


4. Stok kuralları
Amazon genelde kesin sayı vermez; üç sinyal verir: "bol stokta",
"sadece N kaldı", "tükendi".
Amazon durumuYapılacakBol stoktaeBay'de tavan 2 adet göster"Sadece 3 kaldı"eBay adedini 1'e düşür + ürünü hızlı tarama grubuna al"Sadece 1–2 kaldı"Listeyi duraklat (qty 0)TükendiListeyi duraklat (qty 0)
Duraklat = sil DEĞİL. Liste durur, qty 0 olur; stok gelince geri açılır.
Geri açarken: Önce veriyi yeniden çek → fiyatı yeniden hesapla → SONRA aç.
Asla eski fiyattan açma.
Scraper gereği: API'nin "az kaldı / Only N left" sinyalini ayrı parse et,
sadece var/yok yetmez.

MÜNHASIRLIK (2026-07-06): Bir depo ürünü YALNIZ BİR mağazaya yüklenir/dağıtılır.
ebay-auto-upload: herhangi bir kullanıcıda kapatılmamış (ended olmayan) listing'i
olan ASIN havuzdan düşer; distribute-products: distributions none:{} (hiç
dağıtılmamış). Listing "ended" olursa ASIN yeniden boşa çıkar.

5. Tarama (polling) — kademeli
SADECE YÜKLENMİŞ ÜRÜN TARANIR (2026-07-06): dispatch-polls yalnız "takibe
değer" listing'i olan ürünleri tarar (eBay'de yayınlanmış+kapatılmamış, yayın
hattında aktif, ya da hatasız stok-duraklatmalı recovery adayı). Depoda boşta
duran / yayına hiç çıkmamış / tüm listeleri kapatılmış ürüne ScrapingBee
kredisi yakılmaz. Admin /admin/depot sayfasında "Yüklendi / Boşta" filtresi var.
Hepsini sık taramak hem pahalı hem gereksiz. Risk grubuna göre ayır:
GrupKapsamSıklıkSıcakaz stoklu / çok satan / pahalı15 dk (gerekirse 10 dk)Normalortalama ürünler1–3 saatÖlübol stok, satmıyor, ucuz12 saat
Bir ürün az-stok bölgesine girince otomatik sıcak gruba taşınır.
Sipariş-anı doğrulama (en kritik koruma): eBay sipariş webhook'u tetiklenince,
sipariş işlenmeden ÖNCE o ürünün Amazon fiyat + stoğu canlı bir kez daha çekilir.
Uygunsa işlenir; stok bitmiş / fiyat zıplamışsa sipariş iptal/iade edilir.
Bu, tarama aralığındaki "gecikme penceresi" zararını kapatan parçadır.

6. Veritabanı şeması (taslak)
sql-- Kullanıcılar (kiracılar)
users (
  id, email, password_hash, plan, created_at
)

-- Bağlı eBay mağazaları
ebay_accounts (
  id, user_id FK, ebay_user_id,
  oauth_token_encrypted,        -- ŞİFRELİ saklanacak
  refresh_token_encrypted,      -- ŞİFRELİ saklanacak
  token_expires_at
)

-- Ürün deposu
products (
  id, asin, title, category, ebay_fee_rate,
  amazon_price, amazon_stock_status,   -- in_stock / low(N) / out
  ebay_price, target_margin,           -- varsayılan 0.20
  floor_price, poll_tier,              -- hot / normal / dead
  last_scraped_at, status              -- active / paused
)

-- Kullanıcı listelemeleri (hangi ürün hangi mağazada)
listings (
  id, user_id FK, product_id FK, ebay_listing_id,
  current_qty, current_price, status
)

-- Siparişler
orders (
  id, user_id FK, listing_id FK,
  sold_price, verified_at, fulfillment_status
)

7. Güvenlik (ihlal edilemez)

eBay OAuth token'ları ŞİFRELİ saklanır (at-rest encryption). Düz saklama yok.
API anahtarları (.env), koda asla gömülmez.
Token yenileme (refresh) akışı düzgün kurulur.
Müşteri verisi sızarsa proje biter — bu en yüksek öncelik.


8. Operasyonel kurallar

Günlük otomatik DB yedeği baştan kurulur.
Uptime izleme (örn. UptimeRobot) baştan kurulur. Sistem çökerse
müşterilerin listeleri güncellenmez = zarar = churn.
Tek VPS = tek arıza noktası. Büyüyünce işçi katmanı ayrı sunucuya alınır.
Gerçek maliyet sunucu değil, scraper API istek sayısıdır → kademeli
tarama ile kontrol edilir.


9. Build yol haritası (sırayla — bir anda hepsini yapma)

Kural: Her adım çalışıp test edilmeden sonrakine geçilmez.


 Adım 1 — Çekirdek motor. Komut satırı scripti: ASIN ver →
scraper API'den fiyat + stok çek → repricer formülünü uygula →
Amazon fiyatı, eBay fiyatı, net kâr, stok durumunu yazdır.
Veritabanı yok, arayüz yok. Sadece bu.
 Adım 2 — Hafıza. Sonucu PostgreSQL products tablosuna yaz.
 Adım 3 — Tek mağaza listeleme. eBay Sell API ile KENDİ hesabına
bir ürün listele. Multi-tenant henüz yok.
 Adım 4 — Otomasyon. Adım 1–3'ü iş kuyruğuna koy; kademeli
tarama ile kendi kendine dönsün. Stok/fiyat kurallarını uygula.
 Adım 5 — Sipariş-anı doğrulama. eBay webhook → canlı kontrol.
 Adım 6 — Multi-tenant. Kullanıcı kaydı, OAuth ile mağaza bağlama,
token şifreleme.
 Adım 7 — Müşteri paneli. Frontend: ürün ekleme, kural ayarları, raporlar.
 Adım 8 — Ödeme + plan. (Lemon Squeezy reddedildi ve kaldırıldı, 2026-07-17 —
ödeme sağlayıcısı YOK; satın alma canlı destek + admin manuel aktivasyonla yürür.
Yeni sağlayıcı bulununca burası güncellenecek.)
 Adım 9 — Yedek, izleme, ölçek. Operasyonel sağlamlaştırma.


10. İlk Codex görevi (Adım 1)
Önce: Bir scraper API'sine ücretsiz deneme ile kaydol, API anahtarını al.
Sonra Codex'a ver:
Bir TypeScript scripti yaz (scripts/test-repricer.ts). Komut satırından
bir Amazon ASIN'i alsın. [scraper API adı] kullanarak o ürünün güncel
fiyatını ve stok durumunu çeksin. Sonra şu formülle eBay satış fiyatını
hesaplasın:

eBay_fiyatı = (amazon_fiyatı + 0.40) / (1 - komisyon - 0.20)
komisyon varsayılan 0.136 olsun.

Konsola yazdırsın: Amazon fiyatı, hesaplanan eBay fiyatı, net kâr,
stok durumu. API anahtarını .env dosyasından oku (process.env), koda gömme.

`npx tsx scripts/test-repricer.ts <ASIN>` ile çalışsın. Başka hiçbir şey
ekleme — ne veritabanı, ne web arayüzü, ne Next.js. Sadece bu script.

Not — politika riski (bilinçli kabul edildi)
eBay, Amazon'dan perakende dropshipping'i (retail arbitrage) politikasında
yasaklıyor; tespit halinde hesap askıya alma riski vardır ve bu risk SaaS'ta
müşteri hesaplarına biner. Proje sahibi bu riski bilerek bu modelle ilerlemeyi
seçmiştir. Alternatif (onaylı toptancı tedarikçi modeli) ileride değerlendirilebilir;
mimari aynı kalır, sadece veri kaynağı değişir.

Not — AmazonBot (AliExpress→Amazon) tarafında kargo SLA riski (2026-07-13,
bilinçli kabul edildi)
Amazon satıcı hesap sağlığı eşikleri: Geç Kargo Oranı < %4 (aşılırsa satış
yetkisi kapanır), Zamanında Teslimat > %90, varsayılan handling time 2 gün.
AliExpress'in tipik 2-4 haftalık kargo süresi bu eşikleri yapısal olarak
aşma riski taşır — bu, sadece marka/kategori riski değil, doğrudan kargo
HIZI kaynaklı bir hesap-askıya-alma riskidir. Şu an radar/depo veri modelinde
AliExpress kargo SÜRESİ (sadece kargo MALİYETİ) tutulmuyor, o yüzden bu risk
koda otomatik filtre olarak işlenmedi — operasyonel/manuel bir risk notu
olarak kayıtlı. İleride AliExpress ürün verisinde teslimat süresi tahmini
güvenilir çekilebilirse (resmi API onaylanınca `logistics_info` alanı
kontrol edilmeli), yavaş kargolu ürünleri radar aşamasında eleyen/düşük
skorlayan bir kural eklenebilir.

Not — sipariş-sonrası fiyat değişikliği YASAĞI (repricer güvenlik invaryantı)
Amazon, onaylanmış bir siparişin fiyatının sonradan artırılmasını hesap
kapatan davranış sayar. Mimari gereği zaten güvenli: `amazon-poll-product.ts`/
`amazon-update-listing.ts` SADECE `AmazonListing` (gelecekteki alıcılar için
canlı ilan) fiyatını günceller; `AmazonOrder` (onaylanmış sipariş) hiçbir
worker tarafından yeniden fiyatlandırılmaz, SP-API zaten bunu API düzeyinde
desteklemez. Yeni bir repricing/oto-fiyat özelliği eklenirken bu ayrımı
BOZMAMAK kritik — asla `AmazonOrder.soldPrice` üzerinden yazma yapılmamalı.

Etsy kararı (2026-12-16): Etsy paneli, mağazalar, ürünler, eklenti anahtarları,
siparişler ve otomasyon ana uygulamanın PostgreSQL/Prisma veritabanını kullanır.
Etsy için ayrı Supabase servisi veya ayrı JS otomasyon servisi çalıştırılmaz.
Ürün üretimi TypeScript BullMQ worker'ında yürür; görseller SharkAPI ile üretilir,
kalıcı görseller VPS'teki paylaşılan Etsy medya hacminde tutulur. Bu hacim günlük
veritabanı yedeğiyle birlikte yedeklenir. Mağaza eklemek ödeme sayılmaz; admin
paketi manuel olarak `paid` durumuna alınca otomasyon açılabilir. Katalog
fiyatı admin tarafından tanımlanır; fiyatı olmayan ürün kuyruğa girmez. Chrome
eklentisi sadece Lean API'ye, satıcıya verilen ve sunucuda özeti tutulan eklenti
anahtarıyla bağlanır. Eski EtsyFlow verileri otomatik taşınmaz. İlk port edilen
üretim hattı fiziksel ürünlerdir; dijital ürün üretimi ayrıca uygulanacaktır.
Metin servisi kota/ağ hatası verirse fiziksel katalog için doğrulanmış yerel
başlık/açıklama/13 etiket şablonu kullanılır; görseller yine SharkAPI'den gelir.

Etsy paket kararı (2026-12-16): Mağaza başına 30 günlük Atölye 49,90 USD
(60 ürün, 12 saat), Vitrin 69,90 USD (120 ürün, 6 saat), Zirve 99,90 USD
(180 ürün, 4 saat). Ürün hakkı otomatik, elle ve fotoğraftan üretimin toplamıdır.
Her ürün taslağında 5 görsel; admin tarafından ödeme onayıyla açılan ek 20 USD/30 gün
seçeneğinde 10 görsel bulunur. Ana üretim hattı için mevcut her fiziksel katalog
ürününün ayrı promptu vardır; yeni kategori/ürün eklenince promptu ve admin satış
fiyatı da eklenir. Pinterest ana Etsy sisteminde henüz yoktur ve paketlere dahil
gösterilmez. Etsy'de gerçek ürün fotoğrafı ve bireysel satıcı katkısı gereği,
tamamen bot tarafından üretilmiş fiziksel ilanı uyumlu olarak pazarlama.

Etsy ödeme durumu (2026-12-17): Kullanıcının henüz şirketi veya Stripe hesabı yok;
New Mexico LLC açmayı planlıyor. Şirket ve Stripe onayı gerçekleşmiş sayılmaz.
Etsy paketlerinde canlı tahsilat hâlâ kapalı, admin manuel aktivasyonu geçerli.
Stripe için başlanan taslak kod kullanıcının düzeltmesi üzerine geri alındı.
ABD ve Türkiye vergi yükümlülükleri, şirket ve hesap açılışı öncesi uzmanla
doğrulanmalıdır.

Etsy 3D katalog kararı (2026-12-17): Kullanıcının verdiği 130 ürün adı 3D
kategorisinin ürün türleridir; sıralı tek kaynak `src/lib/etsy/3d-products.ts`.
Referans görseller Listflow kategori CSV'sindeki birebir ürün eşleşmesiyle
indirilip Lean'in kendi VPS Etsy medya hacmine kaydedilir. Lean çalışma anında
Listflow veya Supabase'e bağlanmaz. Her 3D ürünün ayrı onaylı referansı ve
adminin tanımladığı satış fiyatı olmadan üretim/otomasyon başlatılamaz.
Listflow'daki görseli başka ürün için yeniden kullanma. 3D mağazanın tek ürün
türünde mi kalacağı, yoksa 130 tür arasında mı gezeceği ayrıca kararlaştırılır.
Etsy görsel prompt kararı (2026-12-17): 3D, Crochet, Punch Needle ve diğer
fiziksel katalog ürünlerinin her biri için 5 ayrı Lean önerisi vardır. 10 görsel
seçeneği açılacaksa 10 ayrı prompt hazırlanır. Satıcı mağazasında her görselin
promptunu kendisi yazabilir veya "Lean önerilerini kullan" ile hazır önerileri
seçer. Müşteri hiç prompt yazmazsa Lean önerileri otomatik kullanılır; ek 10
görsel açılırsa 6–10. öneriler de hazırdır. Üretimde seçili promptlar SharkAPI'ye
gönderilir; 3D ürününde her görsel
aynı onaylı referansla üretilir ve ürün kimliği korunur.

Etsy katalog fiyatı kararı (2026-12-17): Ürün türünde TRY veya USD satış fiyatı
tanımlı değilse katalog ürünü pasiftir. Fiyatı olan ürün aktif kalır; satış
yalnız mağazanın seçtiği para biriminde pozitif fiyat varsa ve 3D ürününde
onaylı referans görsel bulunuyorsa üretilebilir. Admin fiyatı kaydedince ürünün
aktif durumu otomatik güncellenir; fiyatı kaldırılan para birimindeki açık
otomasyon durur. Mağaza ekleme, ödeme ve fiyat onayından ayrı bir hazırlık
adımı olarak açık kalır. 2026-12-17 kontrolünde canlı 3D kataloğundaki 130
ürünün hiçbirine satış fiyatı girilmemişti; varsayılanları pasiftir.

Etsy 3D başlangıç fiyatları (2026-12-17): Kullanıcı Listflow benzeri kategori
kartlarında satış fiyatı, tedarikçi maliyeti, ABD kargosu ve tahmini kalan tutarı
görmek istedi; önceki uygun fiyat önerilerini kataloğa yazmayı onayladı.
Yalnız şu 10 ürünün USD satış/tedarikçi/ABD kargo tahmini yazılır:
Kalemlik 34,90/6/15; 3D 4'lü bardak altlığı 25/4/10;
Figür 50/10/11; 3D anahtarlık 24,90/4/10;
3D Telefon Standı 25/5/10; 3D şekerlik 60/15/9;
3D Sabunluk 21,90/2,50/9; 3D çanta 90/25/10;
Kulaklık standı 25/5/10; Saksı 24,90/3/10 (USD).
Diğer 120 ürün ve adı verilmemiş 2 USD maliyetli ürün pasif kalır.
Katalogdaki %15 Etsy kesintisi ve kargo Listflow'un kaba varsayımıdır;
gösterilen bakiye kesin net kâr olarak sunulmaz. 4'lü bardak altlığının
4 USD tedarikçi maliyeti setin tamamına aittir.

Etsy fikir hafızası ve görsel zinciri (2026-12-18): Üretim başlamadan önce fikir
PostgreSQL'deki global `EtsyIdea` tablosuna benzersiz anahtarla ayrılır. Aynı
kategori/alt kategori fikri ikinci kez üretilemez ve başka mağazaya atanamaz.
Fikir kaydı görsel üretiminden ÖNCE oluşturulur; SharkAPI başarısız olsa bile
aynı fikir tekrar kullanılmaz. EtsyProduct, fikrine tekil `ideaId` ile bağlanır.
3D ürünlerde adminin kategoriye yüklediği `EtsyCatalogPrice.referenceImage`
ilk görselin referansıdır. İlk görsel VPS medya hacmine kaydedildikten sonra
2–5/10. görseller yalnızca bu ilk görseli referans alır; katalog referansı her
görselde yeniden kullanılmaz. Ürün şekli, parça sayısı, açıklıklar, renk ve
oranlar korunur; yalnızca promptta seçilen sahne/ışık/açı değişir.

Etsy paket ek kararı (2026-12-18): `Fabrika` paketi 30 günde 360 ürün, 2 saatte
bir otomatik üretim ve varsayılan 159,90 USD olarak eklendi. Fiyat admin panelinde
değiştirilebilir; ödeme sağlayıcısı/otomatik tahsilat açılmış sayılmaz.

Etsy üretim kontrolü (2026-12-18): Müşteri panelinde manuel "Üretimi durdur/başlat"
kontrolü yoktur. Üretim kapısı yalnızca adminin doğruladığı `paymentStatus=paid`
durumudur; sunucu bunu `automationActive` ve `nextRunAt` alanlarına yansıtır.
Ödeme kapanınca cron otomatik durur, tekrar onaylanınca hemen kontrol kuyruğuna
girer. Geçici SharkAPI görsel indirme/5xx hataları yeni client reference ile üç
denemeye kadar yeniden denenir; son hata beş dakika sonraki cron kontrolüne
bırakılır. 3D mağaza açılışında `__MIXED__` (arayüzde "Karışık ürün yükle")
seçilebilir; fiyatı ve onaylı referansı hazır alt kategorilerden her üretimde
birini seçer.
Etsy Kendi Ürünlerim kararı (2026-12-18): Mağaza oluşturma kategorilerinde
`Kendi Ürünlerim / Tek fotoğraftan varyant` özel modu bulunur. Bu mod katalog
fiyatı/referansı ve Etsy katalog cron'unu kullanmaz. Kullanıcı aktif ve ödenmiş
mağazasına fotoğraf + kısa açıklama yükler; ürün fotoğraf kuyruğuna alınır,
orijinal fotoğrafla toplam 5 veya 10 görsel üretilir ve hazır EtsyProduct
`Ürünlerim` bölümüne aktarılır. Aynı mağazadaki yüklemeler paket saat aralığıyla
sıralanır: Atölye 12, Vitrin 6, Zirve 4, Fabrika 2 saat. Pinterest paylaşım
Chrome eklentisi ve Driver.js araştırması bu karardan ayrıdır; henüz yapılmadı.

Etsy yapısal fikir kararı (2026-12-18): Fikir üretimi yalnız renk, ışık veya arka
plan varyasyonu yapamaz. OpenAI istemi ve yerel yedek katalog; ürünün görünür
formunu, pozunu, motifini veya geometrisini değiştirmeyi zorunlu kılar. Hayvan
ve karakter ürünlerinde form havuzu farklı tür/pozları döndürür; oturan kedi,
ayakta köpek veya yatan ayı yalnızca çeşitlilik örnekleridir, sabit şablon
değildir. Düz/tekstil ürünlerinde de rozet, madalyon, dalga, asimetrik patch gibi
ürüne uygun farklı tasarım aileleri seçilir. Referans görsel ürün tipini,
işlevini ve malzemesini doğrular; dekoratif tasarımı kopyalamaz.

Etsy üretilebilirlik kararı (2026-12-19): İlk ürün görselinin fikri sade ve
tedarikçi dostu olmalıdır. Tek parça veya az sayıda sağlam parça, kalın/yuvarlak
özellikler ve geniş okunabilir şekiller tercih edilir. İnce çıkıntı, küçük kesik,
karmaşık kabartma, çok sayıda süs, yoğun doku, derin undercut ve zor baskı/kalıp
geometrisi kullanılmaz. Bu kural 3D, Crochet, Punch Needle, Tshirt, Cam Saat,
Metal Wall Art ve Kendi Ürünlerim ilk görselleri için geçerlidir; sonraki görseller
yalnızca ilk ürünü koruyup sahne/açı/ışığı değiştirir.
