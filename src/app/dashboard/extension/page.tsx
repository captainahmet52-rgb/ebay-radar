"use client";

import { motion } from "framer-motion";
import { Chrome, Download, MousePointerClick, FolderOpen, ToggleRight, CheckCircle2 } from "lucide-react";
import { ExtensionTokenCard } from "./extension-token";

const EXTENSION_ZIP = "/lean-automation-extension.zip";

const steps = [
  {
    icon: Download,
    title: "1. Eklentiyi indir",
    desc: "Aşağıdaki butondan .zip dosyasını indir ve bilgisayarında bir klasöre çıkar (sağ tık → Tümünü ayıkla).",
  },
  {
    icon: Chrome,
    title: "2. Chrome'da eklenti sayfasını aç",
    desc: "Adres çubuğuna chrome://extensions yaz ve Enter'a bas. (Edge için edge://extensions)",
  },
  {
    icon: ToggleRight,
    title: "3. Geliştirici modunu aç",
    desc: "Sağ üst köşedeki \"Geliştirici modu\" (Developer mode) anahtarını aç.",
  },
  {
    icon: FolderOpen,
    title: "4. Paketlenmemiş öğe yükle",
    desc: "\"Paketlenmemiş öğe yükle\" (Load unpacked) butonuna tıkla → az önce çıkardığın klasörü seç.",
  },
  {
    icon: CheckCircle2,
    title: "5. Hazır!",
    desc: "Eklenti çubuğa eklenir (LA simgesi). Kendin Gönder için aşağıdan anahtar oluştur → eklenti Ayarlar sekmesine yapıştır.",
  },
];

const features = [
  "Amazon aramasında ürünlere onay kutusu — kârlıları işaretle, ASIN topla",
  "Tekli ürün sayfasında (dp) da ASIN'i tanır — panelden tek tıkla listeye ekle",
  "Sayfa üstünde yüzen panel (sürüklenebilir) — tek tek ya da \"Tümünü Seç\"",
  "Filtreler: Min/Max Fiyat, Min Yorum, Min Puan, Teslimat (gün), Sadece Prime",
  "Filtreyle \"Tümünü Seç\" — sadece kritere uyan ürünleri işaretler",
  "Seçili ASIN'leri kopyala → panele \"Toplu ASIN\" ile yapıştır",
  "OTO SİPARİŞ: eBay siparişlerin eklentide listelenir → \"Siparişi ver\" → kendi Amazon hesabında alıcının adresiyle sipariş hazırlanır (ücretsiz)",
  "Adres güvenliği: ödeme sayfasında alıcı adı + posta kodu doğrulanır; istersen son onayı da eklenti verir",
  "YENİ SATIŞ BİLDİRİMİ: 15 dakikada bir kontrol — masaüstü bildirimine tıkla, sipariş Amazon'da hazırlansın (istersen tamamen kendiliğinden)",
  "OTO TAKİP: 6 saatte bir Amazon \"Siparişlerim\" sabit sekmede taranır; elle verdiğin siparişler de eşleşir, takip numaraları eBay'e kendiliğinden yüklenir",
];

export default function ExtensionPage() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="ln-page ln-dorta"
    >
      {/* Header */}
      <div className="ln-bas">
        <h1 className="text-white">
          <Chrome aria-hidden="true" /> Chrome Eklentisi
        </h1>
        <p>Amazon&apos;da kârlı ürün bul, ASIN topla, eBay&apos;e yüklemeye hazırla.</p>
      </div>

      {/* Download card */}
      <div className="ln-renk ln-z1 ln-vitrin !flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-lg font-extrabold">Lean Automation — ASIN Grabber + Kendin Gönder</p>
          <p className="text-sm mt-1">Sürüm 0.9.2 · Chrome / Edge · ~30 KB</p>
        </div>
        <a
          href={EXTENSION_ZIP}
          download
          className="ln-beyaz inline-flex w-full sm:w-auto justify-center items-center gap-2 px-6 py-3 rounded-full font-extrabold text-sm whitespace-nowrap"
        >
          <Download className="h-5 w-5" />
          Eklentiyi İndir (.zip)
        </a>
      </div>

      <ExtensionTokenCard />

      {/* Install steps */}
      <div>
        <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
          <MousePointerClick className="h-5 w-5 text-violet-400" />
          Kurulum (2 dakika)
        </h2>
        <ol className="ln-dyol">
          {steps.map(({ icon: Icon, title, desc }, i) => (
            <motion.li
              key={title}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.05, duration: 0.25 }}
              className={`ln-z${i + 1}`}
            >
              <span className="ln-dyol-no" aria-hidden="true"><Icon className="h-5 w-5" /></span>
              <div className="ln-dyol-metin">
                <p className="text-white font-extrabold text-[15px]">{title}</p>
                <p className="text-slate-300 text-sm mt-0.5 break-words">{desc}</p>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>

      {/* Features */}
      <div>
        <h2 className="text-lg font-semibold text-white mb-4">Eklenti ne yapar?</h2>
        <ul className="ln-is space-y-3">
          {features.map((f) => (
            <li key={f} className="flex items-start gap-2.5 text-sm text-slate-300">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0 mt-0.5" />
              {f}
            </li>
          ))}
        </ul>
      </div>

      <p className="text-[13px] text-slate-400 border-t border-slate-700/50 pt-4">
        Not: Eklenti şu an &quot;Paketlenmemiş öğe&quot; olarak kurulur (Chrome Web Store onayı sürecinde).
        Tüm kod açık ve okunurdur. Yakında mağaza üzerinden tek tıkla kurulum gelecek.
      </p>
    </motion.div>
  );
}
