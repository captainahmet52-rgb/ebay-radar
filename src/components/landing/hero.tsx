import Link from "next/link";
import { cssVars } from "./roving";
import { HeroShowcase } from "./hero-showcase";

// [sol %, boyut px, süre s, gecikme s]
const BUBBLES: [number, number, number, number][] = [
  [6, 14, 16, -2], [14, 9, 12, -9], [23, 18, 19, -5], [34, 10, 13, -12], [47, 13, 17, -7],
  [58, 8, 11, -3], [69, 16, 18, -10], [78, 11, 14, -1], [88, 15, 20, -6], [94, 9, 12, -13],
];

/** Hero: tek <h1>, açıklama, çağrı düğmeleri; altında platform seçici + ahtapot sahnesi (istemci). */
export function Hero() {
  return (
    <section className="hero">
      <div className="bubbles" aria-hidden="true">
        {BUBBLES.map(([l, s, d, dl]) => (
          <i key={l} style={cssVars({ "--l": `${l}%`, "--s": `${s}px`, "--d": `${d}s`, "--dl": `${dl}s` })} />
        ))}
      </div>
      <div className="wrap">
        <div className="hero-copy">
          <h1>Mağazalarını sekiz kolla yöneten sistem</h1>
          <p className="hero-sub">eBay ve Etsy mağazan için ürünü bulur, ilanı açar, stoğu ve fiyatı takip eder, siparişi yönetir. Amazon ve Shopify yakında.</p>
          <div className="hero-btns">
            <Link className="btn btn-fill" href="/register">Ücretsiz başla</Link>
            <a className="btn btn-line" href="#panel">Paneli gör</a>
          </div>
          <p className="hero-fine">
            eBay ve Etsy için dropshipping otomasyonu, Amazon ve Shopify yakında. 7 gün ücretsiz, kredi kartı gerekmez, mağaza başına 50 ürün.
          </p>
        </div>
        <HeroShowcase />
      </div>
    </section>
  );
}
