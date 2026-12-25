"use client";

// Duyuru: yalnız eski Chrome eklentisi kullanan satıcı görür; eklenti güncellenip sinyal verince kaybolur.
import { useEffect, useState } from "react";
import { Puzzle } from "lucide-react";

export function ExtensionUpdateBand() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/etsy/extension-key", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { update?: string | null } | null) => setVersion(j?.update ?? null))
      .catch(() => {}); // duyuru alınamazsa sayfa normal açılır
  }, []);

  if (!version) return null;
  return (
    <section className="ln-band" role="status" aria-label="Chrome eklentisi duyurusu">
      <span className="ln-band-tape" aria-hidden="true" />
      <div className="ln-band-body">
        <Puzzle aria-hidden="true" />
        <div>
          <b>Etsy Chrome eklentisi güncellendi ({version})</b>
          <p>
            Sende eski sürüm var, lütfen güncelle:{" "}
            <a href="/etsy-extension.zip" download style={{ textDecoration: "underline", fontWeight: 700 }}>yeni eklentiyi indir</a>
            , dosyaları eski klasörün üstüne çıkar, Chrome&apos;da chrome://extensions sayfasında eklentinin yenile simgesine bas. Anahtarın silinmez.
          </p>
        </div>
      </div>
    </section>
  );
}
