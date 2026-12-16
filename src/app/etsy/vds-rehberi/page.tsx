"use client";

import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/etsy/shared";
import { ExtensionKeyCard } from "@/components/etsy/extension-key-card";

/** Satıcı rehberi: eklentiyi VDS'te 7/24 çalıştırmak (bilgisayar kapalıyken de ürün yüklensin, sipariş gelsin). */

interface Step {
  title: string;
  items: string[];
  warn?: string;
}

const STEPS: Step[] = [
  {
    title: "VDS kirala",
    items: [
      "Windows Server işletim sistemli bir VDS al. En az 2 çekirdek ve 4 GB RAM önerilir; 3'ten fazla mağaza için 8 GB.",
      "Satıcı firma sana IP adresi, kullanıcı adı (genelde Administrator) ve şifre verir.",
    ],
  },
  {
    title: "VDS'e bağlan",
    items: [
      "Kendi bilgisayarında Başlat'a \"Uzak Masaüstü Bağlantısı\" yaz ve aç.",
      "IP adresini yaz, Bağlan'a bas, kullanıcı adı ve şifreyi gir.",
    ],
  },
  {
    title: "Chrome'u kur, her mağazaya ayrı profil aç",
    items: [
      "VDS içinde Google Chrome'u indirip kur.",
      "Her Etsy mağazası için ayrı Chrome profili kullan: sağ üstteki profil simgesi > Ekle.",
      "Her profilde YALNIZ o mağazanın Etsy hesabına giriş yap ve \"beni hatırla\"yı işaretle.",
    ],
  },
  {
    title: "Eklentiyi kur",
    items: [
      "Chrome'da adres çubuğuna chrome://extensions yaz.",
      "Sağ üstten \"Geliştirici modu\"nu aç, \"Paketlenmemiş öğe yükle\"ye bas ve eklenti klasörünü seç.",
      "Bunu her mağaza profilinde ayrı ayrı yap.",
    ],
  },
  {
    title: "Eklentiyi ayarla",
    items: [
      "Client ID: Mağazalarım sayfasında o mağazanın kartındaki kodu gir.",
      "Lean anahtarı: bu sayfanın üstündeki anahtarı gir (tüm mağazaların için aynı anahtar).",
      "Otomatik modu aç. Eklenti bekleyen ürünleri Etsy'ye yükler ve bağlantı durumunu Lean Automation'a gönderir.",
    ],
  },
  {
    title: "VDS yeniden başlasa da kendiliğinden açılsın",
    items: [
      "Chrome ayarları > Sistem: \"Google Chrome kapatıldığında arka plan uygulamalarını çalıştırmaya devam et\" AÇIK olsun.",
      "Chrome ayarları > Başlangıçta: \"Kaldığın yerden devam et\".",
      "Windows'ta Win+R > shell:startup yaz; açılan klasöre her mağaza profilinin Chrome kısayolunu koy (profil simgesi > profil adının yanındaki kalem > \"Masaüstü kısayolu oluştur\").",
      "VDS açılınca Windows oturumunun kendiliğinden açılması için Microsoft'un ücretsiz \"Autologon\" aracını kullan; yoksa yeniden başlatmadan sonra Chrome açılmaz.",
      "Denetim Masası > Güç seçenekleri: uyku ve ekran kapanması \"Hiçbir zaman\".",
    ],
  },
  {
    title: "Bağlantıdan doğru çık",
    items: [
      "İşin bitince Uzak Masaüstü penceresini sağ üstteki X ile kapat. Chrome VDS'te çalışmaya devam eder.",
    ],
    warn: "Başlat > \"Oturumu kapat\" (Sign out) YAPMA. Oturum kapanırsa Chrome da kapanır ve eklenti durur.",
  },
  {
    title: "Çalıştığını kontrol et",
    items: [
      "Siparişlerim sayfasının üstünde her mağaza için yeşil \"Eklenti çalışıyor\" yazısını görmelisin.",
      "Kırmızı \"kapalı\" görürsen VDS ya da Chrome kapanmış olabilir; VDS'e bağlanıp Chrome'u aç.",
      "\"Etsy oturumu kapalı\" hatası: o mağazanın Chrome profilinde Etsy'ye tekrar giriş yap.",
      "\"Eklenti anahtarı geçersiz\" hatası: anahtarı yeniden üretip eklentiye gir.",
    ],
  },
];

export default function VdsGuidePage() {
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="VDS Kurulum Rehberi"
        subtitle="Eklentiyi bir sanal sunucuda (VDS) çalıştır: bilgisayarın kapalıyken de bekleyen ürünlerin Etsy'ye yüklenebilsin."
      />
      <ExtensionKeyCard showGuideLink={false} />
      <a href="/etsy-extension.zip" download
        className="mb-5 inline-flex rounded-lg bg-[#f1641e] px-4 py-2.5 text-sm font-bold text-[#0c0a09]">
        Etsy Chrome eklentisini indir
      </a>
      <ol className="space-y-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="bg-[#1c1917] border border-[#292524] rounded-xl p-4 sm:p-5">
            <h2 className="font-bold text-[#f5f5f4] mb-2">
              <span className="text-[#f1641e] mr-2">{i + 1}.</span>
              {s.title}
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#d6d3d1] leading-relaxed">
              {s.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {s.warn && (
              <p className="mt-3 flex items-start gap-2 text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                {s.warn}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
