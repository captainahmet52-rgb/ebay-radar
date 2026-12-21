import Image from "next/image";

const RULES: { icon: React.ReactNode; title: string; text: string }[] = [
  {
    icon: <><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
    title: "Satışı kanıtlanmamış ürün depoya girmez",
    text: "Rakip mağazalarda satışı görülmeyen ürünü depoya almayız.",
  },
  {
    icon: <><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></>,
    title: "Gıda ve ilaç asla yüklenmez",
    text: "Bu kategoriler eBay'de sorun çıkarır, sistem onları baştan eler.",
  },
  {
    icon: <><path d="M3 7l9-4 9 4-9 4z" /><path d="M3 7v10l9 4 9-4V7" /><path d="M9 14l6-6" /></>,
    title: "Amazon'da stok biterse ilan hemen 0'a çekilir",
    text: "Elinde olmayan ürünü satıp sipariş iptal etmezsin.",
  },
  {
    icon: <><path d="M12 3v18" /><path d="M16.5 7.5C15.5 6.3 14 6 12 6c-2.5 0-4 1.1-4 3s1.5 2.6 4 3 4 1.1 4 3-1.5 3-4 3c-2 0-3.5-.4-4.5-1.7" /></>,
    title: "Fiyat değişince eBay fiyatı kâr payını koruyarak güncellenir",
    text: "Amazon fiyatı artarsa eBay fiyatı da onunla birlikte artar.",
  },
  {
    icon: <><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z" /><circle cx="12" cy="10" r="2.6" /></>,
    title: "Mağazan ABD'de kayıtlıysa ilanlar ABD konumlu açılır",
    text: "Konum uyuşmadığı için sipariş kaçırmazsın.",
  },
  {
    icon: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="M3.5 17l5-4 4 3 3-2 5 3.5" /></>,
    title: "Etsy'de ürünün kendisi değişmez, yalnız ortamı değişir",
    text: "Fotoğraftan üretilen sahne görselleri aynı ürünü farklı yerlerde gösterir.",
  },
];

export function Rules() {
  return (
    <section className="sec" id="kurallar" aria-labelledby="k-h">
      <div className="wrap rules">
        <div>
          <div className="sec-head">
            <h2 id="k-h">Sistem bu kurallarla çalışır</h2>
          </div>
          <ul className="rule-list">
            {RULES.map((r) => (
              <li key={r.title}>
                <svg viewBox="0 0 24 24" aria-hidden="true">{r.icon}</svg>
                <h3>{r.title}</h3>
                <p>{r.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="rules-img">
          <Image src="/brand/ahtapot-laptop.webp" width={639} height={639} alt="Dizüstü bilgisayarla çalışan mor ahtapot maskotu" sizes="(max-width: 819px) 260px, 440px" />
        </div>
      </div>
    </section>
  );
}
