"use client";

// 4) "Kâr marjı" — listeleme fiyatını belirleyen alan: User.uploadProfitMarginPct
//    (worker: Listing.marginPct + resolvePricingParams). Canlı örnek, gerçek fiyat motorundan gelir.

import { useState } from "react";
import { examplePriceLineTr } from "@/lib/auto-upload-view";
import type { ActionResult } from "./use-settings";
import type { Settings } from "./types";
import { C, Hint, SaveNote, cardStyle, inputStyle, primaryBtnStyle } from "./styles";
import { Label } from "../depot/ui";

const SLIDER_MIN = 5;
const SLIDER_MAX = 60;

interface Props {
  draft: Settings;
  savedMargin: number;
  onChange: (pct: number) => void;
  onSave: () => Promise<ActionResult>;
}

export function MarginCard({ draft, savedMargin, onChange, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const pct = draft.uploadProfitMarginPct;
  const dirty = pct !== savedMargin;

  async function save() {
    setBusy(true);
    setNote(null);
    const r = await onSave();
    setNote({ text: r.message, ok: r.ok });
    setBusy(false);
  }

  const example = examplePriceLineTr({
    ebaySite: draft.uploadEbaySite,
    sourceMarket: draft.uploadSourceMarket,
    marginPct: pct,
    ebayIntlFeePct: draft.ebayIntlFeePct,
    ebayFxFeePct: draft.ebayFxFeePct,
    crossExtraPct: draft.crossExtraPct,
    crossExtraFixed: draft.crossExtraFixed,
  });

  return (
    <section style={cardStyle} aria-labelledby="margin-title">
      <div id="margin-title"><Label>KÂR MARJI</Label></div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <input
          type="range" aria-label="Kâr marjı yüzdesi" min={SLIDER_MIN} max={SLIDER_MAX} step={1}
          value={Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, pct))}
          onChange={(e) => onChange(parseInt(e.target.value, 10))}
          style={{ flex: "1 1 160px", minWidth: 0, accentColor: C.accent }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <input
            type="number" inputMode="decimal" aria-label="Kâr marjı (yüzde)" min={0} max={100} step={1} value={pct}
            onChange={(e) => onChange(Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))}
            style={{ ...inputStyle, width: 72, textAlign: "center", fontWeight: 700 }}
          />
          <span style={{ color: C.muted }}>%</span>
        </div>
        <button type="button" style={{ ...primaryBtnStyle, opacity: !dirty || busy ? 0.5 : 1 }} onClick={save} disabled={!dirty || busy}>
          Kaydet
        </button>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: "0.88rem", color: C.text }} aria-live="polite">{example}</p>
      <Hint>Bu oran tüm mağazaların yeni ilanlarına uygulanır. Kayıt sonrası açılacak ilanlar bu marjla fiyatlanır.</Hint>
      <SaveNote note={note} />
    </section>
  );
}
