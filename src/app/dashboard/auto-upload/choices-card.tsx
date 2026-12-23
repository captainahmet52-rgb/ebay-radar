"use client";

// 5) İki segmentli seçim — ikisi de MAĞAZA bazlıdır ve worker'ın okuduğu alanlara bağlıdır:
//    Fiyat sırası → EbayAccount.uploadPriceStrategy (fetchStoreCandidates),
//    Onay → EbayAccount.uploadApprovalMode (uploadForStore: manual → "pending_approval").
//    (Eski kullanıcı seviyesi "uploadAutoPublish" worker'da okunmadığı için gösterilmez.)

import { useState } from "react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import type { PriceStrategy } from "@/lib/ebay/upload-strategy";
import { ApprovalList } from "./approval-list";
import type { ActionResult } from "./use-settings";
import type { ProfilePatch } from "./use-store-profile";
import { C, Hint, SaveNote, cardStyle, segBtnStyle } from "./styles";
import { Label } from "../depot/ui";

const STRATEGY_OPTIONS: { value: PriceStrategy; label: string }[] = [
  { value: "cheap", label: "Ucuz önce" },
  { value: "mixed", label: "Karışık" },
  { value: "expensive", label: "Pahalı önce" },
];

interface Props {
  storeName: string | null;
  view: UploadProfileView | null;
  loadError: string | null;
  onSave: (patch: ProfilePatch) => Promise<ActionResult>;
}

function Segmented<T extends string>(props: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  disabled: boolean;
  onPick: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={props.label} style={{ marginBottom: 12 }}>
      <Label>{props.label}</Label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {props.options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={props.value === o.value}
            disabled={props.disabled}
            onClick={() => props.value !== o.value && props.onPick(o.value)}
            style={{ ...segBtnStyle(props.value === o.value), opacity: props.disabled ? 0.6 : 1 }}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ChoicesCard({ storeName, view, loadError, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);

  async function save(patch: ProfilePatch) {
    setBusy(true);
    setNote(null);
    const r = await onSave(patch);
    setNote({ text: r.message, ok: r.ok });
    setBusy(false);
  }

  return (
    <section style={cardStyle} aria-label="Fiyat stratejisi ve onay">
      {storeName && <Hint>Bu iki seçim “{storeName}” mağazası için geçerli.</Hint>}

      {!storeName ? (
        <Hint>Seçenekler eBay mağazası bağlanınca açılır.</Hint>
      ) : loadError ? (
        <div style={{ color: C.warning, fontSize: "0.82rem", marginTop: 8 }}>Mağaza ayarları alınamadı: {loadError}</div>
      ) : !view ? (
        <Hint>Yükleniyor…</Hint>
      ) : (
        <div style={{ marginTop: 10 }}>
          <Segmented
            label="FİYAT STRATEJİSİ"
            options={STRATEGY_OPTIONS}
            value={view.profile.uploadPriceStrategy}
            disabled={busy}
            onPick={(v) => save({ uploadPriceStrategy: v })}
          />
          {view.plan.strategyHint && <div style={{ fontSize: "0.75rem", color: C.accent2, margin: "-6px 0 12px" }}>{view.plan.strategyHint}</div>}
          <Label>ONAY</Label>
          {([
            { value: "manual" as const, title: "Her gün göreyim, ben onaylayayım", detail: "Ürünler hazırlanır, sen onaylayınca yayınlanır." },
            { value: "auto" as const, title: "Hepsini onaylıyorum, otomatik yüklensin", detail: "Hazırlanan ilanlar doğrudan yayına gider." },
          ]).map((option) => {
            const active = view.profile.uploadApprovalMode === option.value;
            return <button key={option.value} type="button" aria-pressed={active} disabled={busy}
              onClick={() => !active && save({ uploadApprovalMode: option.value })}
              style={{ width: "100%", display: "flex", alignItems: "flex-start", gap: 10, textAlign: "left", padding: 12, marginBottom: 8, borderRadius: 14, cursor: "pointer", color: C.text, border: `1px solid ${active ? C.accent2 : "transparent"}`, background: "transparent" }}>
              <span aria-hidden style={{ color: active ? C.accent2 : C.muted, fontWeight: 700 }}>{active ? "✓" : "○"}</span>
              <span><strong style={{ display: "block", fontSize: 13 }}>{option.title}</strong><span style={{ display: "block", color: C.muted, fontSize: 12, marginTop: 3 }}>{option.detail}</span></span>
            </button>;
          })}
        </div>
      )}

      <SaveNote note={note} />
      <ApprovalList />
    </section>
  );
}
