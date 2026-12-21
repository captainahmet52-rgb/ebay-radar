import { FAQ } from "@/lib/faq";
import { FaqStructuredData } from "@/components/structured-data";

/** SSS: görünür liste ve FAQPage JSON-LD aynı kaynaktan (lib/faq) beslenir. */
export function Faq() {
  return (
    <section className="sec faq" id="sss" aria-labelledby="f-h">
      <FaqStructuredData />
      <div className="wrap">
        <div className="sec-head">
          <h2 id="f-h">Sık sorulan sorular</h2>
          <p>Amazon, eBay, Etsy ve Shopify otomasyonu hakkında merak edilenler.</p>
        </div>
        <div className="faq-list">
          {FAQ.map((item) => (
            <details key={item.q}>
              <summary>
                {item.q}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
