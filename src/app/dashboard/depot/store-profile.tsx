"use client";

import { useState } from "react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import type { ActionResult } from "../auto-upload/use-settings";
import { C } from "../auto-upload/styles";
import { Inner, Panel } from "./ui";
import { ProfileCategories } from "./profile-categories";
import { ProfilePriceBand } from "./profile-price-band";
import { ProfileTheme } from "./profile-theme";

export function StoreProfile({ view, loading, error, onSave, hasStore }: {
  view: UploadProfileView | undefined | null; loading: boolean; error: string | null;
  onSave: (patch: Record<string, unknown>) => Promise<ActionResult>; hasStore: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  async function save(patch: Record<string, unknown>) {
    setBusy(true); setMessage(null);
    try { const r = await onSave(patch); setMessage({ text: r.message, ok: r.ok }); }
    finally { setBusy(false); }
  }
  if (!hasStore) return <Panel title="Mağaza profilim"><p style={{ margin: 0, color: C.muted, fontSize: 13 }}>Önce <a href="/dashboard/stores" style={{ color: C.accent }}>eBay mağazanı bağla</a>.</p></Panel>;
  return <>
    <Panel title="Mağaza profilim">
      <p style={{ color: C.muted, fontSize: 13, lineHeight: 1.55, margin: "0 0 16px" }}>Hiçbir şey seçmezsen mağazana her kategoriden ürün yüklenir. En fazla 5 kategori seçersen mağazan o alanda uzmanlaşır ve yalnızca o ürünler yüklenir.</p>
      {loading && <p style={{ color: C.muted, fontSize: 13 }}>Profil yükleniyor…</p>}
      {error && <p role="alert" style={{ color: C.warning, fontSize: 13 }}>Profil alınamadı: {error}</p>}
      {view && <>
        <ProfileCategories view={view} busy={busy} onChange={categories => void save({ uploadCategories: categories })} />
        <Inner style={{ marginTop: 14 }}><ProfilePriceBand view={view} busy={busy} onChange={(min, max) => void save({ ebayPriceMin: min, ebayPriceMax: max })} /></Inner>
        <p role="status" style={{ minHeight: 18, color: message?.ok ? C.success : C.danger, fontSize: 12, margin: "8px 0" }}>{message?.text ?? ""}</p>
        {view.warnings.map(w => <p key={w} style={{ color: C.warning, fontSize: 12, margin: "5px 0" }}>{w}</p>)}
        <p style={{ color: C.muted, fontSize: 12, margin: "8px 0 0" }}>Premium: satış kanıtı olan ve kâr × talep skoru en iyi %25 içinde olan ürün.</p>
      </>}
    </Panel>
    {view && <Panel title="Temaya göre ürün bul"><ProfileTheme view={view} busy={busy} onPrioritize={keyword => void save({ priorityKeyword: keyword })} /></Panel>}
  </>;
}
