import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: `Gizlilik Politikası ve KVKK Aydınlatma Metni | ${SITE.name}`,
  description: `${SITE.name} gizlilik politikası ve 6698 sayılı KVKK kapsamında aydınlatma metni.`,
  alternates: { canonical: "/privacy" },
};

// Yurt dışında yerleşik hizmet sağlayıcılar (KVKK md. 9 — aktarım şeffaflığı).
// Yeni bir dış servis eklenince BURAYA da eklenmeli.
const PROCESSORS: Array<{ name: string; purpose: string; data: string }> = [
  { name: "Sunucu / barındırma sağlayıcısı (yurt dışı veri merkezi)", purpose: "Uygulamanın ve veritabanının çalıştırılması", data: "Tüm hesap ve kullanım verileri" },
  { name: "Anthropic (ABD)", purpose: "Yapay zeka ile ürün metni, reklam ve video senaryosu üretimi", data: "Ürün başlıkları ve kategorileri (kişisel veri gönderilmez)" },
  { name: "fal.ai (ABD)", purpose: "AI ürün görseli ve video üretimi", data: "Ürün görselleri; UGC video için yüklediğin fotoğraf" },
  { name: "ElevenLabs (ABD)", purpose: "Video seslendirme", data: "Video konuşma metni" },
  { name: "eBay, Amazon, Etsy, Shopify, Meta (ABD/AB)", purpose: "Bağladığın hesaplar üzerinden listeleme, sipariş ve reklam işlemleri", data: "Erişim jetonları, ürün, sipariş ve reklam verileri" },
  { name: "CJ Dropshipping, AliExpress (Çin)", purpose: "Tedarik ve siparişin alıcıya gönderilmesi", data: "Sipariş içeriği ve alıcının teslimat bilgileri" },
  { name: "Kargo takip servisleri (kargo firmaları, takip doğrulama)", purpose: "Kargo durumunun takibi", data: "Takip numarası ve kargo firması" },
  { name: "tawk.to (yurt dışı)", purpose: "Canlı destek sohbeti — yalnız sen sohbeti açınca yüklenir", data: "Sohbet içeriği, IP adresi, tarayıcı bilgisi" },
];

const RIGHTS = [
  "Kişisel verilerinin işlenip işlenmediğini öğrenme,",
  "İşlenmişse buna ilişkin bilgi talep etme,",
  "İşlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,",
  "Yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme,",
  "Eksik veya yanlış işlenmişse düzeltilmesini isteme,",
  "KVKK md. 7 şartları çerçevesinde silinmesini veya yok edilmesini isteme,",
  "Düzeltme ve silme işlemlerinin, verilerin aktarıldığı üçüncü kişilere bildirilmesini isteme,",
  "Münhasıran otomatik sistemlerle analiz edilmesi sonucu aleyhine bir sonuç çıkmasına itiraz etme,",
  "Kanuna aykırı işleme sebebiyle zarara uğraman hâlinde zararın giderilmesini talep etme.",
];

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id}>
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <div className="mt-2 space-y-2 text-slate-300">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const mail = (
    <a href={`mailto:${LEGAL.supportEmail}`} className="text-emerald-400 hover:underline">
      {LEGAL.supportEmail}
    </a>
  );

  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-slate-200">
      <Link href="/" className="text-sm text-emerald-400 hover:underline">
        ← Ana sayfa
      </Link>
      <h1 className="mt-6 text-3xl font-bold text-white">Gizlilik Politikası ve KVKK Aydınlatma Metni</h1>
      <p className="mt-2 text-sm text-slate-400">Son güncelleme: {LEGAL.updated}</p>

      <div className="mt-8 space-y-8 leading-relaxed">
        <Section title="1. Veri Sorumlusu">
          <p>
            6698 sayılı Kişisel Verilerin Korunması Kanunu (&quot;KVKK&quot;) uyarınca kişisel
            verilerin, veri sorumlusu sıfatıyla <strong>{LEGAL.controller}</strong> tarafından
            ({SITE.name}, {SITE.url}) aşağıda açıklanan şekilde işlenir. İletişim: {mail}
          </p>
        </Section>

        <Section title="2. İşlenen Kişisel Veriler">
          <ul className="list-disc space-y-1 pl-6">
            <li><strong>Kimlik/iletişim:</strong> e-posta adresi.</li>
            <li><strong>Hesap güvenliği:</strong> şifrenin geri döndürülemez özeti (şifrenin kendisi saklanmaz), oturum bilgisi.</li>
            <li><strong>Bağlı hesaplar:</strong> eBay, Amazon, Etsy, Shopify ve Meta erişim jetonları (AES-256-GCM ile şifreli).</li>
            <li><strong>İşlem verileri:</strong> ürün, listeleme, fiyat, sipariş, reklam ve kredi hareketleri.</li>
            <li><strong>Teknik veriler:</strong> IP adresi, tarayıcı bilgisi, hata ve güvenlik kayıtları.</li>
            <li><strong>Yüklediğin içerik:</strong> UGC video için yüklediğin fotoğraf (fotoğrafta bir kişi varsa onun görüntüsü).</li>
            <li><strong>Destek:</strong> canlı destek sohbetine yazdıkların.</li>
          </ul>
        </Section>

        <Section title="3. İşleme Amaçları ve Hukuki Sebepler">
          <ul className="list-disc space-y-1 pl-6">
            <li>
              Hesabının açılması, otomasyon hizmetinin sunulması, bağlı mağazalarında senin adına işlem
              yapılması, ödeme ve kredi takibi — <em>sözleşmenin kurulması ve ifası (KVKK md. 5/2-c)</em>.
            </li>
            <li>
              Güvenlik kayıtları, dolandırıcılık ve kötüye kullanımın önlenmesi, hizmetin iyileştirilmesi —{" "}
              <em>meşru menfaat (KVKK md. 5/2-f)</em>.
            </li>
            <li>
              Yetkili kurumların talepleri ve mevzuattan doğan saklama yükümlülükleri —{" "}
              <em>hukuki yükümlülük (KVKK md. 5/2-ç)</em>.
            </li>
            <li>
              Hakların tesisi, kullanılması veya korunması (ör. uyuşmazlık) —{" "}
              <em>KVKK md. 5/2-e</em>.
            </li>
          </ul>
          <p>Verilerin satılmaz, pazarlama amacıyla üçüncü kişilerle paylaşılmaz.</p>
        </Section>

        <Section title="4. Toplama Yöntemi">
          <p>
            Veriler; kayıt formu, panelde yaptığın işlemler, bağladığın pazar yeri hesaplarının
            API&apos;leri, çerezler ve sunucu kayıtları aracılığıyla elektronik ortamda,
            otomatik veya kısmen otomatik yollarla toplanır.
          </p>
        </Section>

        <Section title="5. Aktarım ve Yurt Dışına Aktarım">
          <p>
            Hizmeti sunabilmek için veriler, aşağıdaki hizmet sağlayıcılara yalnız ilgili amaçla
            sınırlı olarak aktarılır. Bu sağlayıcıların bir kısmı yurt dışında yerleşiktir; aktarım
            KVKK md. 9 hükümlerine uygun şekilde gerçekleştirilir. Ayrıca kanunen yetkili kamu
            kurumlarına, talep hâlinde aktarım yapılabilir.
          </p>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-left text-sm">
              <thead className="text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Alıcı</th>
                  <th className="py-2 pr-4 font-medium">Amaç</th>
                  <th className="py-2 font-medium">Veri</th>
                </tr>
              </thead>
              <tbody>
                {PROCESSORS.map((p) => (
                  <tr key={p.name} className="border-t border-slate-800 align-top">
                    <td className="py-2 pr-4">{p.name}</td>
                    <td className="py-2 pr-4">{p.purpose}</td>
                    <td className="py-2">{p.data}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="6. Mağaza Alıcılarının Verileri">
          <p>
            Bağladığın mağazalardaki siparişlerde yer alan alıcı bilgileri (ad, teslimat adresi vb.)
            yalnız senin talimatınla, siparişin tedarikçiye iletilmesi ve kargo takibi için işlenir.
            Bu veriler bakımından veri sorumlusu sen, {SITE.name} ise veri işleyendir; alıcılarını
            aydınlatma yükümlülüğü sana aittir.
          </p>
        </Section>

        <Section title="7. Çerezler">
          <p>
            Sitede yalnız oturumunu açık tutmak için zorunlu çerezler kullanılır; reklam veya analiz
            çerezi kullanılmaz. Canlı destek (tawk.to) yalnız &quot;Canlı destek&quot; düğmesine
            tıkladığında yüklenir ve o andan itibaren kendi çerezlerini kullanabilir.
          </p>
        </Section>

        <Section title="8. Saklama Süresi">
          <p>
            Hesap verilerin hesabın açık olduğu sürece saklanır; hesabın silindiğinde kişisel verilerin
            ve pazar yeri jetonların silinir, anonim hâle getirilir ya da mevzuatın zorunlu kıldığı
            süre (ör. ticari kayıtlar) dolana kadar erişimi kısıtlı şekilde saklanır. eBay üzerinden gelen
            hesap silme bildirimleri otomatik işlenir. Güvenlik kayıtları makul bir süre sonra silinir.
          </p>
        </Section>

        <Section title="9. Güvenlik">
          <p>
            Veriler şifreli bağlantı (HTTPS) üzerinden iletilir; erişim jetonları AES-256-GCM ile
            şifrelenir, şifreler geri döndürülemez şekilde saklanır ve sisteme erişim yetkiyle sınırlıdır.
          </p>
        </Section>

        <Section title="10. KVKK Kapsamındaki Hakların (md. 11)">
          <ul className="list-disc space-y-1 pl-6">
            {RIGHTS.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p>
            Taleplerini kayıtlı e-posta adresinden {mail} adresine iletebilirsin. Başvurun en geç
            30 gün içinde ücretsiz olarak sonuçlandırılır (işlem ayrıca bir maliyet gerektirirse
            Kurul&apos;un belirlediği tarife uygulanabilir). Yanıttan memnun kalmazsan Kişisel
            Verileri Koruma Kurulu&apos;na şikâyette bulunabilirsin.
          </p>
        </Section>
      </div>

      <p className="mt-12 text-sm text-slate-500">
        Ayrıca bkz.{" "}
        <Link href="/terms" className="text-emerald-400 hover:underline">
          Kullanım Şartları
        </Link>
        .
      </p>
    </main>
  );
}
