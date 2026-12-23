"use client";

import { useState } from "react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { THEME_CHIPS } from "@/lib/ebay/upload-strategy";
import { C, inputStyle } from "../auto-upload/styles";
import { pillStyle, solidBtnStyle, Tag } from "./ui";

export function ProfileTheme({ view, busy, onPrioritize }: { view: UploadProfileView; busy: boolean; onPrioritize: (keyword: string | null) => void }) {
  const [keyword, setKeyword] = useState(""); const [count, setCount] = useState<number | null>(null); const [counting, setCounting] = useState(false); const [error, setError] = useState<string | null>(null);
  async function search(word: string) {
    setKeyword(word); setError(null); setCount(null); if (word.trim().length < 2) return;
    setCounting(true);
    try { const r = await fetch(`/api/ebay/accounts/${view.account.id}/upload-plan?keyword=${encodeURIComponent(word)}`); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "Aranamadı"); setCount(j.count as number); }
    catch (e) { setError(e instanceof Error ? e.message : "Aranamadı"); } finally { setCounting(false); }
  }
  const active = view.profile.priorityActive && view.profile.priorityKeyword;
  return <div><p style={{ color: C.muted, fontSize: 13, lineHeight: 1.5, margin: "0 0 12px" }}>Ürünün İngilizce kelimesini yaz (yılbaşı için christmas). Yukarıda seçtiğin kategori ve fiyata göre kaç ürün olduğunu gösterir; beğendiklerini mağazana önce yükletirsin.</p>
    <div style={{ display: "flex", gap: 8 }}><input placeholder="İngilizce kelime: christmas" aria-label="İngilizce tema kelimesi" value={keyword} maxLength={40} onChange={e => { setKeyword(e.target.value); setCount(null); }} onKeyDown={e => e.key === "Enter" && void search(keyword)} style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
      <button type="button" style={solidBtnStyle} disabled={counting || keyword.trim().length < 2} onClick={() => void search(keyword)}>{counting ? "Aranıyor…" : "Ara"}</button>
    </div>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 12 }}>{THEME_CHIPS.map(c => <button key={c.keyword} type="button" disabled={busy} style={pillStyle(false)} onClick={() => void search(c.keyword)}>{c.label} ({c.keyword})</button>)}</div>
    {count !== null && <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 12, color: C.text, fontSize: 13 }}>
      <span>{count.toLocaleString("tr-TR")} hazır ürün eşleşiyor.</span>
      <button type="button" disabled={busy} style={pillStyle(false)} onClick={() => onPrioritize(keyword.trim())}>Önce bunları yükle</button>
    </div>}{error && <p role="alert" style={{ color: C.warning, fontSize: 12 }}>{error}</p>}
    {active && <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 12 }}><Tag tone="good">Aktif tema: {view.profile.priorityKeyword}</Tag><button type="button" disabled={busy} style={pillStyle(false)} onClick={() => onPrioritize(null)}>Temayı kaldır</button></div>}
  </div>;
}
