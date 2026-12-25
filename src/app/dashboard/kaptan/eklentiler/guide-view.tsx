"use client";

// Eklentiler → Rehber: bizim eklentiye (scanner-extension) ve bizim API adresine göre yazıldı.

export const API_URL = "https://leanautomation.pro";

export const INSTALL_STEPS = [
  "Eklenti zip'ini indir (üstteki \"Eklentiyi indir\"), VDS'te bir klasöre çıkar.",
  "Chrome'da adres çubuğuna chrome://extensions yaz, sağ üstten \"Geliştirici modu\"nu aç.",
  "\"Paketlenmemiş öğe yükle\"ye bas, çıkardığın klasörü seç. (Eski sürüm varsa kartındaki yenile simgesi yeter.)",
  "Burada \"Yeni eklenti ekle\" ile anahtarını al (lean_scan_ ile başlar, bir kez gösterilir).",
  `Eklenti simgesine tıkla, API adresi hazır gelir (${API_URL}); anahtarı yapıştır, "Kaydet ve bağlantıyı test et"e bas. Üstte "Bu eklenti: Stok kontrol 7" gibi adı çıkar.`,
  "Amazon'u aç (sayfayı bir kez yenile), eklenti simgesine tıkla ve \"Başlat\"a bas. Başlat'a basmazsan panelde 10 dk sonra düşmüş görünür.",
];

export const ETSY_STEPS = [
  "Etsy Arayıcı klasörünü VDS'te C:\\etsy-arayici olarak çıkar.",
  "Chrome'da chrome://extensions aç, \"Geliştirici modu\"nu aç, \"Paketlenmemiş öğe yükle\" ile klasörü seç.",
  "Burada \"Anahtar al\"a bas: ETSY- ile başlayan kod çıkar (24 saat geçerli, tek kullanımlık).",
  "Eklentinin Ayarlar'ında site adresine https://leanautomation.pro yaz, kodu yapıştır, Bağla'ya bas.",
  "İlk tur 1-3 dakika içinde başlar. Ürünleri Etsy indirim takip sayfasından ekle.",
];

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-2">
      <h3 className="text-sm font-bold text-slate-200">{title}</h3>
      <div className="text-sm text-slate-300 space-y-2 leading-relaxed">{children}</div>
    </section>
  );
}

export function GuideView() {
  return (
    <div className="space-y-4">
      <Card title="Bu eklenti ne işe yarar?">
        <p>
          VDS&apos;teki Chrome&apos;da çalışan küçük bir yardımcı. Amazon&apos;u insan hızında gezip bizim için bilgi toplar: <b>Stok kontrol</b> takipteki ürünlerin fiyat/stoğuna bakar
          (eBay ilanlarını güncel tutar), <b>Ürün verisi</b> Radar&apos;ın istediği ürün sayfalarını okur, <b>ASIN toplayıcı</b> kelime arayıp yeni ürün (ASIN) bulur.
        </p>
        <p>
          Hepsi aynı eklenti; hangisi olacağını anahtarı alırken seçtiğin <b>çalışma türü</b> ve <b>site</b> (Amazon US / UK) belirler. Önce <b>stok kontrol</b> eklentileri lazım.
        </p>
      </Card>

      <Card title="🛠️ Nasıl kurulur?">
        <ol className="list-decimal pl-5 space-y-1.5">
          {INSTALL_STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="text-xs text-slate-400">
          Chrome&apos;u sekmeleri yavaşlatmadan açmak için eklenti klasöründeki <b>Chrome-Baslat.bat</b> dosyasını kullan; RDP penceresini X ile kapatma, <b>RDP-Kapat-Calismaya-Devam.bat</b>&apos;ı çalıştır.
          Güncelleme: yeni dosyaları eski klasörün üstüne kopyala, chrome://extensions&apos;ta yenile simgesine bas (anahtar silinmez).
        </p>
      </Card>

      <Card title="👀 Her gün bakacakların">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Üstteki halka tam mı? &quot;Tam yol ileri 🚀&quot; yazıyorsa sorun yok; &quot;Eksik var&quot; ise kaç eklenti eksik olduğu Durum&apos;da yazar.</li>
          <li>Kırmızı noktalı (Kapalı) ya da sarı (Gecikti) eklenti var mı? Karttaki <b>Çalışıyor mu? Kontrol et</b>&apos;e bas; sebebi Türkçe yazar.</li>
          <li>CAPTCHA yazan eklenti var mı? Aşağıdaki maddeye bak, VDS&apos;e bağlanıp elle geç.</li>
          <li>Yeni eklenti açtıysan doğru sunucuya bağlı mı? Kartın ⚙ düğmesinden değiştirilir.</li>
        </ul>
      </Card>

      <Card title="🧯 Sık sorunlar">
        <ul className="space-y-2.5">
          <li>
            <b>CAPTCHA / &quot;alışverişe devam et&quot; sayfası çıktı.</b> Eklenti o sayfaya <u>hiç dokunmaz</u>, çalışmayı durdurur, sunucuya haber verir ve bip çalar. İlk seferde 30 dk dinlenir (işini diğer eklentiler alır);
            kısa sürede tekrar çıkarsa &quot;CAPTCHA&quot; durumuna geçer. Sen VDS&apos;e uzak masaüstüyle (RDP) bağlanıp Amazon doğrulamasını <b>kendin geç</b>; eklenti geçtiğini anlayıp devam eder
            (devam etmezse karttaki &quot;Çözdüm, devam&quot;a bas). Otomatik çözme denenmez.
          </li>
          <li>
            <b>Kapalı görünüyor.</b> VDS açık mı, Chrome açık mı, Amazon sekmesi duruyor mu, eklentide &quot;Başlat&quot;a basılı mı bak. Eklenti 2 dakikada bir sunucuya haber verir; 5 dk haber yoksa &quot;Gecikti&quot;, 30 dk yoksa &quot;Kapalı&quot; yazar.
          </li>
          <li>
            <b>Hiç bağlanmadı.</b> Anahtarı eklentiye yapıştırıp &quot;Kaydet ve bağlantıyı test et&quot;e bastın mı? API adresi {API_URL} olmalı. &quot;Anahtar geçersiz&quot; diyorsa eklenti silinmiş ya da durdurulmuş olabilir.
          </li>
          <li>
            <b>Anahtarı kaybettim.</b> Anahtar yalnız bir kez gösterilir. Eski eklentiyi sil, yenisini ekle.
          </li>
          <li>
            <b>Bugün sayısı artmıyor.</b> Başlat&apos;a basılı mı, Chrome&apos;da Amazon sekmesi açık mı bak; kuyrukta o eklentinin işi yoksa (ör. ürün verisi/ASIN) de artmaz.
          </li>
        </ul>
      </Card>
    </div>
  );
}
