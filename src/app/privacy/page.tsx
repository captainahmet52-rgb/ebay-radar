import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { MarketingShell, MARKETING_VIEWPORT } from "@/components/marketing/marketing-shell";
import { LEGAL, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: `Gizlilik Politikası ve KVKK Aydınlatma Metni | ${SITE.name}`,
  description: `${SITE.name} gizlilik politikası ve 6698 sayılı KVKK kapsamında aydınlatma metni.`,
  alternates: { canonical: "/privacy" },
};

export const viewport = MARKETING_VIEWPORT;

// Yurt dışında yerleşik hizmet sağlayıcılar (KVKK md. 9 — aktarım şeffaflığı).
// Yeni bir dış servis eklenince BURAYA da eklenmeli.
const PROCESSORS: Array<{ name: string; purpose: string; data: string }> = [
  { name: "Google (ABD)", purpose: "Google ile giriş — yalnız bu yolu seçersen", data: "E-posta adresin ve Google hesap kimliğin" },
  { name: "Sunucu / barındırma sağlayıcısı (yurt dışı veri merkezi)", purpose: "Uygulamanın ve veritabanının çalıştırılması", data: "Tüm hesap ve kullanım verileri" },
  { name: "Anthropic (ABD)", purpose: "Yapay zeka ile ürün metni, reklam ve video senaryosu üretimi; eBay alıcı mesajlarını sınıflandırma ve yanıt taslağı", data: "Ürün başlıkları ve kategorileri; alıcı mesajının konusu ve metni (alıcının kullanıcı adı ayrıca gönderilmez)" },
  { name: "OpenAI (ABD)", purpose: "Etsy ürün fikri, başlık, açıklama ve etiket üretimi", data: "Ürün bilgileri; fotoğraftan ürün üretiminde yüklediğin fotoğraf ve notun" },
  { name: "SharkAPI", purpose: "Etsy ürün görseli üretimi", data: "Ürün tarifi ve görselleri; yüklediğin ürün fotoğrafı" },
  { name: "fal.ai (ABD)", purpose: "AI ürün görseli ve video üretimi", data: "Ürün görselleri; UGC video için yüklediğin fotoğraf" },
  { name: "ElevenLabs (ABD)", purpose: "Video seslendirme", data: "Video konuşma metni" },
  { name: "eBay, Amazon, Etsy, Shopify, Meta (ABD/AB)", purpose: "Bağladığın hesaplar üzerinden listeleme, sipariş ve reklam işlemleri", data: "Erişim jetonları, ürün, sipariş ve reklam verileri" },
  { name: "CJ Dropshipping, AliExpress (Çin)", purpose: "Tedarik ve siparişin alıcıya gönderilmesi", data: "Sipariş içeriği ve alıcının teslimat bilgileri" },
  { name: "Kargo takip servisleri (kargo firmaları, takip doğrulama)", purpose: "Kargo durumunun takibi", data: "Takip numarası ve kargo firması" },
  { name: "Ship to More", purpose: "Etsy siparişleri için kargo etiketi oluşturma", data: "Alıcının adı, teslimat adresi ve telefonu" },
  { name: "Telegram (yurt dışı)", purpose: "Bağladığında sana bildirim gönderilmesi", data: "Telegram sohbet kimliğin ve bildirim içeriği (alıcının kullanıcı adı ve mesajı yer alabilir)" },
  { name: "Apify", purpose: "Herkese açık rakip reklamlarının taranması", data: "Arama kelimesi (kişisel veri gönderilmez)" },
  { name: "YouTube (ABD)", purpose: "Eğitim videolarının oynatılması", data: "IP adresi ve tarayıcı bilgisi" },
  { name: "ImprovMX ve Google Gmail (yurt dışı)", purpose: "Destek adresine yazdığın e-postaların bize ulaşması", data: "E-posta adresin ve mesajının içeriği" },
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
      <h2>{title}</h2>
      <div className="mk-sec-body">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const mail = (
    <a href={`mailto:${LEGAL.supportEmail}`}>
      {LEGAL.supportEmail}
    </a>
  );

  return (
    <MarketingShell>
    <article className="wrap mk-legal">
      <Link href="/" className="mk-back">
        ← Ana sayfa
      </Link>
      <h1>Gizlilik Politikası ve KVKK Aydınlatma Metni</h1>
      <p className="mk-updated">Son güncelleme: {LEGAL.updated}</p>

      <div className="mk-legal-body">
        <Section title="1. Veri Sorumlusu">
          <p>
            6698 sayılı Kişisel Verilerin Korunması Kanunu (&quot;KVKK&quot;) uyarınca kişisel
            verilerin, veri sorumlusu sıfatıyla <strong>{LEGAL.controller}</strong> tarafından
            ({SITE.name}, {SITE.url}) aşağıda açıklanan şekilde işlenir. İletişim: {mail}
          </p>
        </Section>

        <Section title="2. İşlenen Kişisel Veriler">
          <ul>
            <li><strong>Kimlik/iletişim:</strong> e-posta adresi; Telegram bağlarsan Telegram sohbet kimliğin.</li>
            <li><strong>Hesap güvenliği:</strong> şifrenin geri döndürülemez özeti (şifrenin kendisi saklanmaz), oturum bilgisi.</li>
            <li><strong>Bağlı hesaplar:</strong> eBay, Amazon, Etsy, Shopify ve Meta erişim jetonları (AES-256-GCM ile şifreli).</li>
            <li><strong>İşlem verileri:</strong> ürün, listeleme, fiyat, sipariş, reklam ve kredi hareketleri.</li>
            <li><strong>Teknik veriler:</strong> IP adresi, tarayıcı bilgisi, hata ve güvenlik kayıtları.</li>
            <li><strong>Yüklediğin içerik:</strong> UGC video için yüklediğin fotoğraf (fotoğrafta bir kişi varsa onun görüntüsü).</li>
            <li><strong>Destek:</strong> canlı destek sohbetine yazdıkların.</li>
          </ul>
        </Section>

        <Section title="3. İşleme Amaçları ve Hukuki Sebepler">
          <ul>
            <li>
              Hesabının açılması, otomasyon hizmetinin sunulması, bağlı mağazalarında senin adına işlem
              yapılması, ödeme ve kredi takibi — <em>sözleşmenin kurulması ve ifası (KVKK md. 5/2-c)</em>.
            </li>
            <li>
              Güvenlik kayıtları, dolandırıcılık ve kötüye kullanımın önlenmesi, hizmetin iyileştirilmesi —{" "}
              <em>meşru menfaat (KVKK md. 5/2-f)</em>.
            </li>
            <li>
              Kayıt olup paket kullanmıyorsan, kurulum desteği için ekibimizin kayıtlı e-postan üzerinden
              sana ulaşabilmesi — <em>meşru menfaat (KVKK md. 5/2-f)</em>. İstemezsen {mail} adresine
              yazman yeterlidir.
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
            sınırlı olarak aktarılır. Bu sağlayıcıların çoğu yurt dışındadır; hizmeti kullandığında
            tabloda yazan veriler yurt dışında da işlenir. Bir sağlayıcıya hangi verinin, hangi
            güvenceyle aktarıldığını {mail} adresine yazarak sorabilirsin. Ayrıca kanunen yetkili kamu
            kurumlarına, talep hâlinde aktarım yapılabilir.
          </p>
          <div className="mk-table-wrap">
            <table className="mk-table">
              <thead>
                <tr>
                  <th scope="col">Alıcı</th>
                  <th scope="col">Amaç</th>
                  <th scope="col">Veri</th>
                </tr>
              </thead>
              <tbody>
                {PROCESSORS.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.purpose}</td>
                    <td>{p.data}</td>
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
          <ul>
            <li>
              <strong>Hesap, mağaza, ürün, sipariş ve mesaj kayıtları:</strong> hesabın açık olduğu sürece.
              Hesabını sildiğinde hemen silinir.
            </li>
            <li>
              <strong>Yedekler:</strong> veritabanı yedekleri 30 gün, yüklenen görsellerin yedekleri 7 gün
              sonra silinir. Sildiğin veri bu süre sonunda yedeklerden de çıkar.
            </li>
            <li><strong>Giriş ve kayıt denemelerinde tutulan IP adresi:</strong> 15 dakika.</li>
            <li>
              <strong>Sunucu hata kayıtları:</strong> sınırlı boyutta tutulur, doldukça en eskiler
              otomatik silinir.
            </li>
            <li>
              <strong>Ücretsiz deneme kaydı:</strong> aynı mağazanın ikinci kez deneme almasını önlemek için
              eBay/Amazon mağaza numarası, hesabınla bağı koparılarak saklanır.
            </li>
            <li>
              <strong>Partner komisyon kaydı:</strong> bir partnerin davetiyle geldiysen, ona ödenen tutarın
              kaydı e-posta ve mağaza adın olmadan muhasebe için saklanır.
            </li>
            <li>
              <strong>eBay&apos;de hesabını kapatan alıcılar:</strong> eBay&apos;in bildirimi gelince biten
              siparişlerdeki bilgileri otomatik silinir.
            </li>
          </ul>
          <p id="hesap-silme">
            Hesabını <Link href="/dashboard/settings">Ayarlar</Link> sayfasındaki &quot;Hesabımı
            sil&quot; bölümünden kendin silebilirsin. Kargolanmamış siparişin varsa önce onu tamamlaman
            gerekir. Ekip ve partner hesapları için {mail} adresine yazılır.
          </p>
        </Section>

        <Section title="9. Güvenlik">
          <p>
            Veriler şifreli bağlantı (HTTPS) üzerinden iletilir; erişim jetonları AES-256-GCM ile
            şifrelenir, şifreler geri döndürülemez şekilde saklanır ve sisteme erişim yetkiyle sınırlıdır.
          </p>
        </Section>

        <Section title="10. KVKK Kapsamındaki Hakların (md. 11)">
          <ul>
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

      <p className="mk-legal-foot">
        Ayrıca bkz.{" "}
        <Link href="/terms">
          Kullanım Şartları
        </Link>
        .
      </p>
    </article>
    </MarketingShell>
  );
}
