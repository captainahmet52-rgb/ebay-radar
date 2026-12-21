import { Construction } from "lucide-react";

/**
 * "Hazırlanıyor" bandı (Amazon ve Shopify panelleri). Yol işareti şeridi + sarı zemin;
 * akışın içinde durur, hiçbir kontrolü örtmez ve alttaki sayfaları devre dışı bırakmaz.
 * Renkler tema belirteçlerindendir: sarı zemin üstünde koyu mürekkep yazı, iki temada da okunur.
 */
export function PrepBand({ platform }: { platform: "Amazon" | "Shopify" }) {
  return (
    <section className="ln-band" role="status" aria-label={`${platform} paneli hazırlanıyor`}>
      <span className="ln-band-tape" aria-hidden="true" />
      <div className="ln-band-body">
        <Construction aria-hidden="true" />
        <div>
          <b>{platform} paneli hazırlanıyor</b>
          <p>Bazı bölümler henüz çalışmayabilir.</p>
        </div>
      </div>
    </section>
  );
}
