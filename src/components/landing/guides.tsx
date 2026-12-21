import Link from "next/link";
import { LANDING_PAGES } from "@/content/landing";
import { PLATFORMS } from "./platforms";
import { EBAY_PROFIT_PAGE } from "@/content/tools/ebay-profit";

const TONE = { ebay: "sky", amazon: "cap", etsy: "rose", shopify: "tag" } as const;

const SOON = new Set<string>(PLATFORMS.filter((p) => p.soon).map((p) => p.key));

const EXTRA = [
  { href: "/fiyatlar", title: "Fiyatlar", text: "7 gün ücretsiz dene, mağaza başına 50 ürün. Kredi kartı gerekmez; sonra ihtiyacına uygun paketi seç.", tone: "octo" },
  { href: EBAY_PROFIT_PAGE.path, title: EBAY_PROFIT_PAGE.navLabel, text: "Maliyet, satış fiyatı ve komisyonu gir; net kârı ve başabaş fiyatı gör. Kayıt gerekmez.", tone: "cap" },
  { href: "/blog", title: "Blog", text: "eBay, Amazon, Etsy ve Shopify otomasyonu üzerine rehberler ve satıcı notları.", tone: "sky" },
] as const;

/** Platform rehberleri + fiyat / kâr hesaplama / blog bağlantıları (iç bağlantı ve dönüşüm yolu). */
export function Guides() {
  return (
    <section className="sec guides" id="rehberler" aria-labelledby="g-h">
      <div className="wrap">
        <div className="sec-head">
          <span className="eyebrow">Rehberler</span>
          <h2 id="g-h">Platformunu seç, rehberini oku</h2>
          <p>Her pazar yeri için ayrı bir otomasyon rehberi var. Fiyatları ve ücretsiz kâr hesaplayıcıyı da buradan açabilirsin.</p>
        </div>
        <ul className="gcards">
          {LANDING_PAGES.map((p) => (
            <li key={p.path}>
              <Link href={p.path} className="gcard" data-c={TONE[p.key]}>
                <h3><i />{p.navLabel}{SOON.has(p.key) && <small className="soon">Hazırlanıyor</small>}</h3>
                <p>{p.metaDescription}</p>
                <span className="gmore">Rehberi aç</span>
              </Link>
            </li>
          ))}
        </ul>
        <ul className="gcards gcards-3">
          {EXTRA.map((e) => (
            <li key={e.href}>
              <Link href={e.href} className="gcard" data-c={e.tone}>
                <h3><i />{e.title}</h3>
                <p>{e.text}</p>
                <span className="gmore">Aç</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
