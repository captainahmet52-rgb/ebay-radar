"use client";

// 6) "Gelişmiş ayarlar" — varsayılan KAPALI. Burada yalnız worker'ın gerçekten okuduğu ayarlar vardır.
// (Eski "en az kâr", "en az kâr oranı", "sadece Prime", "otomatik yayınla" alanları worker'da
// okunmadığı için kaldırıldı.) Tek "Kaydet" düğmesi bu bölümün kullanıcı alanlarını kaydeder.

import { useState } from "react";
import { needsHourPicker, SCHEDULE_OPTIONS } from "@/lib/auto-upload-view";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { AdvancedMarket } from "./advanced-market";
import { StoreAdvanced } from "./store-advanced";
import type { ActionResult } from "./use-settings";
import type { ProfilePatch } from "./use-store-profile";
import type { Settings } from "./types";
import { C, FieldLabel, Hint, SaveNote, SectionTitle, cardStyle, inputStyle, primaryBtnStyle, selectStyle } from "./styles";

export const ADVANCED_KEYS: (keyof Settings)[] = [
  "uploadSchedule", "uploadScheduleHour", "uploadMinAmazonPrice", "uploadMaxAmazonPrice",
  "uploadSoldWithinDays", "uploadSourceMarket", "uploadEbaySite", "uploadQuantity", "crossExtraFixed",
];

interface Props {
  draft: Settings;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  onSave: () => Promise<ActionResult>;
  storeName: string | null;
  storeMarketplace: string | null;
  view: UploadProfileView | null;
  loadError: string | null;
  onSaveStore: (patch: ProfilePatch) => Promise<ActionResult>;
}

const divider: React.CSSProperties = { borderTop: `1px solid ${C.border}`, margin: "16px 0 12px" };

/** Kaydetmeden önce yerel doğrulama (Türkçe mesaj; geçerliyse null). */
function validate(d: Settings): string | null {
  if (d.uploadMaxAmazonPrice > 0 && d.uploadMinAmazonPrice > d.uploadMaxAmazonPrice) {
    return "En düşük Amazon fiyatı, en yüksekten büyük olamaz.";
  }
  if (!Number.isInteger(d.uploadQuantity) || d.uploadQuantity < 1) return "Stok adedi en az 1 olmalı.";
  return null;
}

export function AdvancedSettings(p: Props) {
  const { draft, set } = p;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);

  async function save() {
    const problem = validate(draft);
    if (problem) return setNote({ text: problem, ok: false });
    setBusy(true);
    setNote(null);
    const r = await p.onSave();
    setNote({ text: r.message, ok: r.ok });
    setBusy(false);
  }

  return (
    <section style={cardStyle}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="advanced-body"
        onClick={() => setOpen((v) => !v)}
        style={{ width: "100%", background: "none", border: "none", padding: 0, color: C.text, fontWeight: 700, fontSize: "0.95rem", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center" }}
      >
        <span>Gelişmiş ayarlar</span>
        <span aria-hidden style={{ color: C.accent }}>{open ? "▴" : "▾"}</span>
      </button>

      {open && (
        <div id="advanced-body" style={{ marginTop: 14 }}>
          <SectionTitle text="Zamanlama" />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            <div>
              <FieldLabel htmlFor="adv-schedule">Ne sıklıkla?</FieldLabel>
              <select id="adv-schedule" style={selectStyle} value={draft.uploadSchedule} onChange={(e) => set("uploadSchedule", e.target.value)}>
                {SCHEDULE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {needsHourPicker(draft.uploadSchedule) && (
              <div>
                <FieldLabel htmlFor="adv-hour">Saat (Türkiye saati)</FieldLabel>
                <select id="adv-hour" style={selectStyle} value={draft.uploadScheduleHour} onChange={(e) => set("uploadScheduleHour", parseInt(e.target.value, 10))}>
                  {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{i}:00</option>)}
                </select>
              </div>
            )}
          </div>

          <div style={divider} />
          <SectionTitle text="Ürün filtreleri" />
          <FieldLabel htmlFor="adv-min">Amazon fiyat aralığı</FieldLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <input id="adv-min" aria-label="En düşük Amazon fiyatı" type="number" style={{ ...inputStyle, flex: "1 1 100px" }} min={0} step={1} placeholder="En az"
              value={draft.uploadMinAmazonPrice} onChange={(e) => set("uploadMinAmazonPrice", parseFloat(e.target.value) || 0)} />
            <span style={{ color: C.muted }}>—</span>
            <input aria-label="En yüksek Amazon fiyatı" type="number" style={{ ...inputStyle, flex: "1 1 100px" }} min={0} step={1} placeholder="En çok"
              value={draft.uploadMaxAmazonPrice} onChange={(e) => set("uploadMaxAmazonPrice", parseFloat(e.target.value) || 0)} />
          </div>
          <Hint>Önerilen: 5 — 150 arası (Amazon pazarının para biriminde).</Hint>
          <div style={{ marginTop: 12 }}>
            <FieldLabel htmlFor="adv-sold">Satış aktivitesi</FieldLabel>
            <select id="adv-sold" style={selectStyle} value={draft.uploadSoldWithinDays ?? ""} onChange={(e) => set("uploadSoldWithinDays", e.target.value ? parseInt(e.target.value, 10) : null)}>
              <option value="">Filtre yok (tüm ürünler)</option>
              <option value="1">Son 1 günde satılmış</option>
              <option value="3">Son 3 günde satılmış</option>
              <option value="7">Son 7 günde satılmış</option>
              <option value="30">Son 30 günde satılmış</option>
            </select>
            <Hint>Önerilen: son 7 günde satılmış.</Hint>
          </div>

          <div style={divider} />
          <AdvancedMarket draft={draft} storeMarketplace={p.storeMarketplace} set={set} />

          <div style={divider} />
          <SectionTitle text="Stok adedi" />
          <input aria-label="Stok adedi" type="number" style={{ ...inputStyle, maxWidth: 140 }} min={1} value={draft.uploadQuantity}
            onChange={(e) => set("uploadQuantity", parseInt(e.target.value, 10) || 1)} />
          <Hint>Her yeni ilan bu stok adediyle açılır.</Hint>

          <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <button type="button" style={{ ...primaryBtnStyle, opacity: busy ? 0.6 : 1 }} onClick={save} disabled={busy}>
              {busy ? "Kaydediliyor..." : "Gelişmiş ayarları kaydet"}
            </button>
            <SaveNote note={note} />
          </div>

          {p.storeName && (
            <>
              <div style={divider} />
              <SectionTitle text={`Mağaza: ${p.storeName}`} />
              <StoreAdvanced view={p.view} loadError={p.loadError} onSave={p.onSaveStore} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
