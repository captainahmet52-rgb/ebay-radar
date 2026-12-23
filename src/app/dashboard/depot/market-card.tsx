"use client";

import { useState } from "react";
import { AdvancedMarket } from "../auto-upload/advanced-market";
import type { Settings } from "../auto-upload/types";
import type { ActionResult } from "../auto-upload/use-settings";
import { C, SaveNote } from "../auto-upload/styles";
import { Panel, solidBtnStyle } from "./ui";

export function MarketCard({ draft, storeMarketplace, set, onSave }: {
  draft: Settings; storeMarketplace: string | null;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  onSave: () => Promise<ActionResult>;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  async function save() {
    setBusy(true); setNote(null);
    try { const result = await onSave(); setNote({ text: result.message, ok: result.ok }); }
    finally { setBusy(false); }
  }
  return <Panel title="Pazar yeri">
    <p style={{ color: C.muted, fontSize: 13, margin: "0 0 14px" }}>Ürünü hangi Amazon’dan alıp hangi eBay’de satacağını seç. Örnek: Amazon UK → eBay US.</p>
    <AdvancedMarket draft={draft} storeMarketplace={storeMarketplace} set={set} />
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
      <button type="button" style={{ ...solidBtnStyle, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void save()}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
      <SaveNote note={note} />
    </div>
  </Panel>;
}
