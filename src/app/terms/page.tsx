import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: `Kullanım Şartları | ${SITE.name}`,
  description: `${SITE.name} kullanım şartları ve hizmet koşulları.`,
  alternates: { canonical: "/terms" },
};

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-8">
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      <div className="mt-2 space-y-2 text-slate-300">{children}</div>
    </section>
  );
}

export default function TermsPage() {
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
      <h1 className="mt-6 text-3xl font-bold text-white">Kullanım Şartları</h1>
      <p className="mt-2 text-sm text-slate-400">Son güncelleme: {LEGAL.updated}</p>

      <div className="mt-8 space-y-8 leading-relaxed">
        <Section title="1. Taraflar ve Hizmet">
          <p>
            {SITE.name} ({SITE.url}), {LEGAL.controller} tarafından işletilen; Amazon, eBay, Etsy ve
            Shopify için ürün listeleme, fiyatlandırma, stok, sipariş, reklam ve içerik üretimi
            otomasyonu sağlayan bir yazılım hizmetidir. Hesap açarak bu şartları kabul etmiş olursun.
          </p>
        </Section>

        <Section title="2. Hesap Sorumluluğu">
          <p>
            Hesap güvenliğinden ve bağladığın pazar yeri hesaplarında senin adına yapılan işlemlerden
            sen sorumlusun. Doğru ve güncel bilgi vermeyi kabul edersin.
          </p>
        </Section>

        <Section title="3. Pazar Yeri Kuralları">
          <p>
            Bağladığın pazar yerlerinin (eBay, Amazon, Etsy, Shopify, Meta) kendi politikalarına uymak
            senin sorumluluğundadır. {SITE.name}, bu platformların kural değişikliklerinden veya
            hesabına uyguladıkları işlemlerden sorumlu tutulamaz.
          </p>
        </Section>

        <Section id="ucretler" title="4. Ücretler, Yenileme ve İptal">
          <ul className="list-disc space-y-1 pl-6">
            <li>
              <strong>Paket fiyatları</strong> fiyat sayfasında aylık olarak, vergiler ve ödeme
              kuruluşu masrafları hariç gösterilir.
            </li>
            <li>
              <strong>eBay ve Amazon paketleri:</strong> şu an canlı destek üzerinden satın alınır ve
              bir aylık dönem için etkinleştirilir. <strong>Otomatik ödeme çekilmez</strong>; dönem
              sonunda yenileme yalnız senin onayınla ve yeni ödemenle yapılır. Yenilemezsen paket
              dönem sonunda kapanır.
            </li>
            <li>
              <strong>Shopify paketleri</strong> Shopify&apos;ın kendi ödeme sistemiyle faturalanır ve
              iptal edilene kadar <strong>her ay otomatik yenilenir</strong>; tutar ve yenileme
              Shopify onay ekranında gösterilir. İptal için uygulamayı mağazandan kaldırman yeterlidir.
            </li>
            <li>
              İleride otomatik yenilenen bir ödeme yöntemi eklenirse, yenileme tutarı ve tarihi ödeme
              ekranında açıkça yazılır; istediğin an iptal edebilirsin, iptal dönem sonunda geçerli olur.
            </li>
            <li>
              <strong>Kredi cüzdanı</strong> (ör. AI video) ön ödemelidir; başarısız üretimlerin ücreti
              cüzdana otomatik iade edilir. Kullanılmayan kredinin iadesi için bize yazabilirsin.
            </li>
            <li>
              Hizmet elektronik ortamda anında ifa edilen bir yazılım hizmetidir. Tüketici olarak satın
              aldıysan, mevzuattaki cayma hakkı istisnaları saklı kalmak kaydıyla iade taleplerin
              için bize yazabilirsin.
            </li>
          </ul>
        </Section>

        <Section id="abonelik-iptal" title="4.1 Abonelik ve İptal">
          <p>
            Abonelikler <strong>aylıktır</strong> ve istediğin zaman iptal edebilirsin. İptal, bir
            sonraki yenilemeyi durdurur; ödediğin dönem sonuna kadar hizmeti kullanmaya devam
            edersin. İade talepleri için {mail} adresine yazabilirsin.
          </p>
        </Section>

        <Section id="kullanici-icerigi" title="5. Kullanıcı İçeriği, Telif ve Kaldırma">
          <p>
            Yüklediğin fotoğraf, görsel ve metinlerin (&quot;Kullanıcı İçeriği&quot;) sorumluluğu sana
            aittir. Yalnız kendine ait ya da kullanma iznin olan içerik yükleyeceğini; fotoğrafında
            yer alan kişilerin reklamda kullanılmaya açıkça izin verdiğini; başkasına ait telifli,
            markalı veya hukuka aykırı içerik yüklemeyeceğini kabul edersin.
          </p>
          <p>
            {SITE.name}, Kullanıcı İçeriği bakımından 5651 sayılı Kanun kapsamında{" "}
            <strong>yer sağlayıcı</strong> olarak hareket eder; içeriği önceden kontrol etmekle
            yükümlü değildir, ancak hukuka aykırı içerikten haberdar olduğunda erişimi kaldırır.
          </p>
          <p>
            <strong>Telif / hak ihlali bildirimi:</strong> Hakkının ihlal edildiğini düşünüyorsan;
            adını, iletişim bilgini, ihlal edilen hakkı ve ilgili içeriği tanımlayan bilgileri {mail}{" "}
            adresine gönder. Geçerli bildirimler incelenir ve ihlal tespit edilen içerik gecikmeksizin
            kaldırılır; tekrarlayan ihlallerde hesap kapatılabilir.
          </p>
        </Section>

        <Section title="6. Sorumluluk Sınırı">
          <p>
            Hizmet &quot;olduğu gibi&quot; sunulur. Otomasyon kaynaklı dolaylı zararlardan sorumluluk
            kabul edilmez; kanunun izin verdiği ölçüde azami sorumluluk son 1 ayda ödediğin tutarla
            sınırlıdır. Kast ve ağır ihmal hâlleri saklıdır.
          </p>
        </Section>

        <Section title="7. Değişiklikler">
          <p>
            Bu şartlar güncellenebilir; önemli değişiklikler sitede duyurulur. Güncel metin bu
            sayfadadır.
          </p>
        </Section>

        <Section title="8. İletişim">
          <p>Sorular, iade ve bildirimler için: {mail}</p>
        </Section>
      </div>

      <p className="mt-12 text-sm text-slate-500">
        Ayrıca bkz.{" "}
        <Link href="/privacy" className="text-emerald-400 hover:underline">
          Gizlilik Politikası ve KVKK Aydınlatma Metni
        </Link>
        .
      </p>
    </main>
  );
}
