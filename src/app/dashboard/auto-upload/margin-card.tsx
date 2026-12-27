"use client";

// 4) "Kâr marjı" — listeleme fiyatını belirleyen alan: User.uploadProfitMarginPct
//    (worker: Listing.marginPct + resolvePricingParams). Canlı örnek, gerçek fiyat motorundan gelir.

import { useState } from "react";
import { examplePriceLineTr } from "@/lib/auto-upload-view";
import type { ActionResult } from "./use-settings";
import type { Settings } from "./types";
import { marginTiersSchema } from "@/lib/margin-tiers";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import { C, Hint, SaveNote, cardStyle, inputStyle, primaryBtnStyle } from "./styles";
import { Label } from "../depot/ui";
import { MarginTiersEditor } from "./margin-tiers-editor";

const SLIDER_MIN = 5;
const SLIDER_MAX = 60;

interface Props {
  draft: Settings;
  saved: Settings;
  /** Seçili mağazanın çalışan reklam oranı; reklam yoksa null. */
  adRatePct: number | null;
  onChange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  onSave: () => Promise<ActionResult>;
}

export function MarginCard({ draft, saved, adRatePct, onChange, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const pct = draft.uploadProfitMarginPct;
  const dirty = pct !== saved.uploadProfitMarginPct || JSON.stringify(draft.uploadMarginTiers) !== JSON.stringify(saved.uploadMarginTiers)
    || draft.uploadMinProfitAmount !== saved.uploadMinProfitAmount || draft.uploadMaxDeliveryDays !== saved.uploadMaxDeliveryDays;
  const tierMode = draft.uploadMarginTiers !== null;
  const tiers = draft.uploadMarginTiers ?? [];
  const tierError = tiers.length > 0 && !marginTiersSchema.safeParse(tiers).success;
  const sourceSymbol = draft.uploadSourceMarket === "UK" ? "£" : draft.uploadSourceMarket === "DE" ? "€" : "$";
  const ebaySymbol = resolveEbayMarketplace(draft.uploadEbaySite).symbol;

  async function save() {
    setBusy(true);
    setNote(null);
    const r = await onSave();
    setNote({ text: r.message, ok: r.ok });
    setBusy(false);
  }

  const example = (cost?: number) => examplePriceLineTr({
    ebaySite: draft.uploadEbaySite,
    sourceMarket: draft.uploadSourceMarket,
    marginPct: pct,
    ebayIntlFeePct: draft.ebayIntlFeePct,
    ebayFxFeePct: draft.ebayFxFeePct,
    crossExtraPct: draft.crossExtraPct,
    crossExtraFixed: draft.crossExtraFixed,
    ...(cost === undefined ? {} : { amazonPrice: cost }),
    marginTiers: draft.uploadMarginTiers,
    minProfit: draft.uploadMinProfitAmount,
    adRatePct,
  });

  return (
    <section className="ln-oto-marj" style={cardStyle} aria-labelledby="margin-title">
      <div id="margin-title"><Label>KÂR MARJI</Label></div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <input
          type="range" aria-label="Kâr marjı yüzdesi" min={SLIDER_MIN} max={SLIDER_MAX} step={1}
          value={Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, pct))}
          disabled={tierMode}
          onChange={(e) => onChange("uploadProfitMarginPct", parseInt(e.target.value, 10))}
          style={{ flex: "1 1 160px", minWidth: 0, accentColor: C.accent }}
        />
        <div className="ln-oto-yuzde" style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <input
            type="number" inputMode="decimal" aria-label="Kâr marjı (yüzde)" min={0} max={100} step={1} value={pct}
            disabled={tierMode}
            onChange={(e) => onChange("uploadProfitMarginPct", Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))}
            style={{ ...inputStyle, width: 72, textAlign: "center", fontWeight: 700 }}
          />
          <span style={{ color: C.muted }}>%</span>
        </div>
      </div>
      {tierMode && <p style={{ color: C.accent, margin: "8px 0" }}>Kademeler geçerli</p>}
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14 }}><input type="checkbox" checked={tierMode} aria-label="Fiyata göre farklı kâr" onChange={(e) => onChange("uploadMarginTiers", e.target.checked ? [{ upTo: 20, marginPct: 40 }, { upTo: 50, marginPct: 30 }, { upTo: null, marginPct: 20 }] : null)} />Fiyata göre farklı kâr</label>
      {tierMode && <MarginTiersEditor
        tiers={tiers}
        sourceSymbol={sourceSymbol}
        onChange={(next) => onChange("uploadMarginTiers", next)}
      />}
      <label style={{ display: "block", marginTop: 12, color: C.text }}>Satış başına en az kâr
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span>{ebaySymbol}</span><input aria-label="Satış başına en az kâr" type="number" min={0} max={1000} step="0.01" value={draft.uploadMinProfitAmount} onChange={(e) => { const value = Number(e.target.value); onChange("uploadMinProfitAmount", Number.isNaN(value) ? 0 : Math.min(1000, Math.max(0, value))); }} style={{ ...inputStyle, width: 110 }} /></span>
      </label>
      <label style={{ display: "block", marginTop: 12, color: C.text }}>En geç kaç günde teslim edilsin?
        <select aria-label="En geç kaç günde teslim edilsin?" value={draft.uploadMaxDeliveryDays ?? ""} onChange={(e) => onChange("uploadMaxDeliveryDays", e.target.value ? Number(e.target.value) : null)} style={{ ...inputStyle, display: "block", maxWidth: "100%", marginTop: 4 }}>
          <option value="">Sınır yok</option>{[5, 7, 10, 14, ...(draft.uploadMaxDeliveryDays && ![5, 7, 10, 14].includes(draft.uploadMaxDeliveryDays) ? [draft.uploadMaxDeliveryDays] : [])].map((n) => <option key={n} value={n}>En fazla {n} gün</option>)}
        </select>
      </label>
      <Hint>Amazon&apos;un tahmini teslim tarihi bu süreyi aşan ürün yüklenmez. Tarihi bilinmeyen ürünler elenmez.</Hint>
      <p className="ln-oto-ornek" style={{ margin: "10px 0 0", color: C.text }} aria-live="polite">
        {tierMode || draft.uploadMinProfitAmount > 0
          ? [10, 30, 80].map((cost) => <span key={cost} style={{ display: "block" }}>{example(cost)}</span>)
          : example()}
      </p>
      {adRatePct !== null && <Hint>Reklamın açık (%{adRatePct.toLocaleString("tr-TR")}). Reklam ücreti fiyata eklenir, reklamla satılan üründe de kâr marjın korunur.</Hint>}
      <Hint>Kademeler yeni ilanlara ve kendi marjı kayıtlı olmayan ilanlara uygulanır. En az kâr açılırsa yayındaki ilanların fiyatı da sonraki taramada yükselebilir.</Hint>
      <button type="button" style={{ ...primaryBtnStyle, opacity: !dirty || busy || tierError ? 0.5 : 1 }} onClick={save} disabled={!dirty || busy || tierError}>
        Kaydet
      </button>
      <SaveNote note={note} />
    </section>
  );
}
