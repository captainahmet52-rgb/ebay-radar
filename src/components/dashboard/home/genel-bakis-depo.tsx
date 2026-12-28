"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";
import { ShipFromSection, type ShipFromInfo } from "@/app/dashboard/stores/ship-from-section";

// ShipFrom "US" = pazarın kendi ana deposu (policy-defaults), her mağazada Amerika değil
const ANA: Record<string, { ad: string; den: string; kod: string }> = {
  EBAY_US: { ad: "Amerika", den: "Amerika'dan", kod: "US" },
  EBAY_GB: { ad: "İngiltere", den: "İngiltere'den", kod: "GB" },
  EBAY_AU: { ad: "Avustralya", den: "Avustralya'dan", kod: "AU" },
  EBAY_DE: { ad: "Almanya", den: "Almanya'dan", kod: "DE" },
};

interface Props {
  id: string;
  marketplace: string;
  info: ShipFromInfo;
  usReady: boolean;
  onChanged: () => void;
}

function metinler({ current, mode, canListFromUs, ownAddress }: ShipFromInfo, ana: (typeof ANA)[string]) {
  if (current === "OWN") {
    const yer = [ownAddress?.city, ownAddress?.stateOrProvince].filter(Boolean).join(", ");
    return { kod: null, baslik: "Kendi adresin", cumle: `İlanların ${yer || "kendi adresinden"}${yer ? " çıkışlı" : ""} yayınlanıyor.`, ek: null };
  }
  const us = current === "US";
  const ad = us ? ana.ad : "Türkiye";
  const ek = us || mode !== "auto" ? null
    : canListFromUs === null ? `${ana.den} verip veremeyeceğin henüz denenmedi.`
    : canListFromUs === false ? `eBay ${ana.ad} konumuna izin vermedi.` : null;
  return { kod: us ? ana.kod : "TR", baslik: `${ad} deposu`, cumle: `İlanların ${ad} çıkışlı yayınlanıyor.`, ek };
}

export function Depo({ id, marketplace, info, usReady, onChanged }: Props) {
  const [acik, setAcik] = useState(false);
  const ana = ANA[marketplace] ?? ANA.EBAY_US;
  const m = metinler(info, ana);
  const depolar = [
    { key: "US", ad: ana.ad, hazir: usReady },
    { key: "TR", ad: "Türkiye", hazir: info.trLocationReady },
    ...(info.ownReady ? [{ key: "OWN", ad: "Kendi adresin", hazir: true }] : []),
  ];
  return (
    <div className="ln-gb-depo">
      <h4>Ürünler hangi depodan veriliyor?</h4>
      <p className="ln-gb-depo-ad">
        <span className={`ln-gb-bayrak ln-gb-bayrak-${m.kod ?? "OWN"}`} aria-hidden="true">{m.kod ?? <MapPin className="h-5 w-5" />}</span>
        <b>{m.baslik}</b>
      </p>
      <p>{m.cumle}{info.mode === "auto" && " Depo otomatik seçildi."}</p>
      {m.ek && <p className="ln-gb-depo-ek">{m.ek}</p>}
      <h5>Depoların</h5>
      <ul>
        {depolar.map((d) => {
          const kullanilan = info.current === d.key;
          return (
            <li key={d.key}>
              <span>{d.ad}</span>
              <span className={`ln-gb-cip${kullanilan ? " ln-gb-cip-acik" : ""}`}>{kullanilan ? "Kullanılıyor" : d.hazir ? "Hazır" : "Kurulmadı"}</span>
            </li>
          );
        })}
      </ul>
      <button type="button" className="ln-btn ln-btn-line" aria-expanded={acik} onClick={() => setAcik((v) => !v)}>Depoyu değiştir</button>
      {acik && <div className="ln-gb-depo-ayar"><ShipFromSection id={id} info={info} onChanged={onChanged} /></div>}
    </div>
  );
}
