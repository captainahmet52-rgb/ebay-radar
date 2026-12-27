"use client";

import { useMemo, useState } from "react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { MAX_UPLOAD_CATEGORIES } from "@/lib/ebay/upload-strategy";
import { C, inputStyle } from "../auto-upload/styles";
import { Label, pillStyle } from "./ui";

export function ProfileCategories({ view, busy, onChange }: { view: UploadProfileView; busy: boolean; onChange: (categories: string[]) => void }) {
  const [query, setQuery] = useState(""); const [all, setAll] = useState(false);
  const selected = view.profile.uploadCategories; const full = selected.length >= MAX_UPLOAD_CATEGORIES;
  const rows = useMemo(() => {
    const list = view.categories.filter(c => !query.trim() || c.category.toLowerCase().includes(query.trim().toLowerCase()));
    return all || query.trim() ? list : list.filter((c, i) => i < 18 || selected.includes(c.category));
  }, [view.categories, query, all, selected]);
  const hidden = view.categories.filter((c, i) => i >= 18 && !selected.includes(c.category)).length;
  function toggle(name: string) { const has = selected.includes(name); if (!has && full) return; onChange(has ? selected.filter(x => x !== name) : [...selected, name]); }
  return <div><div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}><Label>KATEGORİLER · {selected.length}/{MAX_UPLOAD_CATEGORIES}</Label>{selected.length > 0 && <button type="button" disabled={busy} onClick={() => onChange([])} style={{ background: "none", border: 0, color: C.accent, cursor: "pointer", fontSize: 12 }}>Seçimi temizle</button>}</div>
    {view.categories.length > 18 && <input aria-label="Kategori ara" placeholder="Kategori ara" value={query} onChange={e => setQuery(e.target.value)} style={{ ...inputStyle, marginBottom: 10 }} />}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" style={{ gap: 8 }}>
      {rows.map(c => { const active = selected.includes(c.category); return <button key={c.category} type="button" aria-pressed={active} disabled={busy || (!active && full)} onClick={() => toggle(c.category)} style={{ ...pillStyle(active), textAlign: "left", borderRadius: 12, minHeight: 64, padding: 10, opacity: busy || (!active && full) ? 0.6 : 1 }}>
        <span style={{ display: "block", fontSize: 13, fontWeight: 600 }}><span aria-hidden>{active ? "☑ " : "□ "}</span>{c.category}</span>
        <span style={{ display: "block", color: active ? "inherit" : c.ready < 10 ? C.warning : C.muted, fontSize: 12, marginTop: 5 }}>{c.ready.toLocaleString("tr-TR")} ürün hazır · <span style={{ color: active ? "inherit" : C.success }}>{c.premium.toLocaleString("tr-TR")} premium</span></span>
      </button>; })}
    </div>
    {!query && hidden > 0 && !all && <button type="button" onClick={() => setAll(true)} style={{ marginTop: 9, background: "none", border: 0, color: C.accent, cursor: "pointer" }}>Tümünü göster ({hidden})</button>}
    {rows.length === 0 && <p style={{ color: C.muted, fontSize: 12 }}>Eşleşen kategori yok.</p>}
    {selected.length > 0 && view.uncategorized > 0 && <p style={{ color: C.muted, fontSize: 11 }}>Kategorisi bilinmeyen {view.uncategorized.toLocaleString("tr-TR")} ürün, kategori seçiliyken yüklenmez.</p>}
  </div>;
}
