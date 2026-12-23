"use client";

import { useEffect, useState } from "react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";
import { C, inputStyle } from "../auto-upload/styles";
import { Label, pillStyle } from "./ui";

export function ProfilePriceBand({ view, busy, onChange }: { view: UploadProfileView; busy: boolean; onChange: (min: number | null, max: number | null) => void }) {
  const { ebayPriceMin: min, ebayPriceMax: max } = view.profile;
  const [lo, setLo] = useState(min === null ? "" : String(min)); const [hi, setHi] = useState(max === null ? "" : String(max));
  useEffect(() => { setLo(min === null ? "" : String(min)); setHi(max === null ? "" : String(max)); }, [min, max]);
  const parse = (s: string) => s.trim() ? Number(s.replace(",", ".")) : null;
  const a = parse(lo), b = parse(hi), invalid = (a !== null && (!Number.isFinite(a) || a < 0)) || (b !== null && (!Number.isFinite(b) || b < 0)) || (a !== null && b !== null && a > b);
  const symbol = EBAY_MARKETPLACES[view.account.marketplace]?.symbol ?? "$";
  return <div><Label>eBay satış fiyatı aralığı</Label><p style={{ color: C.muted, fontSize: 12, margin: "0 0 12px" }}>Buraya yazdığın rakam alıcının eBay&apos;de göreceği fiyat, Amazon&apos;daki maliyet değil. Boş bırakırsan sınır yok.</p>
    <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
      {[ ["En düşük fiyat", lo, setLo], ["En yüksek fiyat", hi, setHi] ].map(([label, value, setter]) => <label key={label as string} style={{ flex: 1, color: C.muted, fontSize: 11 }}>{label as string}<div style={{ display: "flex", alignItems: "center", gap: 5 }}><span>{symbol}</span><input aria-label={label as string} inputMode="decimal" placeholder="sınır yok" value={value as string} onChange={e => (setter as (s: string) => void)(e.target.value)} style={inputStyle} /></div></label>)}
    </div>
    {invalid && <p style={{ color: C.warning, fontSize: 12 }}>Fiyat aralığını kontrol et.</p>}
    <button type="button" disabled={busy || invalid} style={pillStyle(false)} onClick={() => onChange(a, b)}>Aralığı uygula</button>
    <p style={{ color: C.muted, fontSize: 12, margin: "12px 0" }}>{view.formulaTr}</p><Label>Hazır bantlar:</Label>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{view.bands.map(band => <button type="button" key={band.id} disabled={busy} style={pillStyle(min === band.min && max === band.max)} onClick={() => onChange(band.min, band.max)}>{band.label} · {band.count.toLocaleString("tr-TR")} ürün</button>)}
      {(min !== null || max !== null) && <button type="button" disabled={busy} style={pillStyle(false)} onClick={() => onChange(null, null)}>Sınırı kaldır</button>}</div>
    <div style={{ marginTop: 14, padding: 12, border: `1px solid ${C.success}`, borderRadius: 12, color: C.success, fontSize: 12 }}>{view.profile.uploadCategories.length ? `${view.profile.uploadCategories.length} kategori` : "Bütün kategoriler"} · {min === null && max === null ? "eBay fiyatı sınırsız" : `${min ?? "sınırsız"} – ${max ?? "sınırsız"}`} → mağazana yüklenmeye hazır {view.readyCount.toLocaleString("tr-TR")} ürün.</div>
  </div>;
}
