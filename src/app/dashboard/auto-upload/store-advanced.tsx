"use client";

import { useEffect, useState } from "react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { AUTO_INCREASE_HARD_CAP } from "@/lib/ebay/upload-strategy";
import { STORE_TIER_LABEL_TR } from "@/lib/ebay/store-subscription";
import type { ActionResult } from "./use-settings";
import type { ProfilePatch } from "./use-store-profile";
import { C, inputStyle } from "./styles";
import { Inner, Label, Tag } from "../depot/ui";

interface Props {
  view: UploadProfileView | null;
  loadError: string | null;
  onSave: (patch: ProfilePatch) => Promise<ActionResult>;
}

export function StoreAdvanced({ view, loadError, onSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const ai = view?.profile.autoIncrease;
  const [enabled, setEnabled] = useState(false);
  const [days, setDays] = useState("7");
  const [mode, setMode] = useState<"add" | "multiply">("add");
  const [value, setValue] = useState("2");
  const [max, setMax] = useState("10");

  useEffect(() => {
    if (!ai) return;
    setEnabled(ai.enabled); setDays(String(ai.everyDays)); setMode(ai.mode);
    setValue(String(ai.value)); setMax(String(ai.max));
  }, [ai?.enabled, ai?.everyDays, ai?.mode, ai?.value, ai?.max]);

  async function save(patch: ProfilePatch) {
    setBusy(true); setMessage("");
    const result = await onSave(patch);
    setMessage(result.message); setBusy(false);
  }

  if (loadError) return <Inner style={{ color: C.warning }}>Mağaza bilgisi alınamadı: {loadError}</Inner>;
  if (!view || !ai) return <Inner>Mağaza ayarları yükleniyor…</Inner>;
  const nDays = parseInt(days, 10), nValue = parseFloat(value.replace(",", ".")), nMax = parseInt(max, 10);
  const valid = Number.isInteger(nDays) && nDays >= 1 && nDays <= 30 && Number.isFinite(nValue) && nValue >= 0.1 && nValue <= 100 && Number.isInteger(nMax) && nMax >= 1 && nMax <= AUTO_INCREASE_HARD_CAP;
  const tier = view.subscription.tier;

  const shield = view.account.shieldMode;

  return <div style={{ display: "grid", gap: 10, paddingBottom: 18 }}>
    {shield !== "normal" && view.account.shieldReason && <p style={{ color: C.warning, fontSize: 12, margin: 0 }}>Hesap Kalkanı: {view.account.shieldReason}</p>}
    <Inner style={{ borderColor: `color-mix(in srgb, ${C.warning} 45%, transparent)` }}>
      <Label>EBAY MAĞAZA PAKETİ</Label>
      <strong style={{ color: C.text, fontSize: 13 }}>{tier ? STORE_TIER_LABEL_TR[tier] : "Paket bilgisi henüz okunmadı"}</strong>
      {view.subscription.advice && <p style={{ color: C.muted, fontSize: 12, margin: "6px 0" }}>{view.subscription.advice.textTr}</p>}
      <p style={{ color: C.muted, fontSize: 11, margin: "6px 0 0" }}>Yalnız bilgi; paket satın alınmaz veya yükseltilmez. Ücretsiz ilan sayıları: {view.subscription.disclaimer}.</p>
    </Inner>
    <Inner>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Label>OTOMATİK ARTIŞ</Label><Tag tone={ai.enabled ? "good" : "plain"}>{ai.enabled ? "AÇIK" : "KAPALI"}</Tag>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, color: C.text, fontSize: 13, margin: "4px 0 10px" }}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Günlük yüklemeyi otomatik artır
      </label>
      <p style={{ color: C.muted, fontSize: 12, margin: "0 0 10px" }}>Yalnız otomasyon çalışırken büyür; eBay limitini ve paket kotanı aşmaz.</p>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, color: C.text, fontSize: 13 }}>
        <span>Her</span><input aria-label="Gün aralığı" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} style={{ ...inputStyle, width: 62 }} />
        <span>günde bir</span><select aria-label="Artış yöntemi" value={mode} onChange={(e) => setMode(e.target.value as "add" | "multiply")} style={{ ...inputStyle, width: 90 }}>
          <option value="add">+ ekle</option><option value="multiply">× çarp</option>
        </select><input aria-label="Artış miktarı" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} style={{ ...inputStyle, width: 64 }} />
        <span>· En fazla</span><input aria-label="Günlük üst sınır" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} style={{ ...inputStyle, width: 64 }} /><span>ilan/gün</span>
      </div>
      <button type="button" disabled={busy || (enabled && !valid)} onClick={() => void save(enabled ? { autoIncreaseEnabled: true, autoIncreaseEveryDays: nDays, autoIncreaseMode: mode, autoIncreaseValue: nValue, autoIncreaseMax: nMax } : { autoIncreaseEnabled: false })}
        style={{ marginTop: 10, color: C.accent, background: "transparent", border: `1px solid ${C.accent}`, borderRadius: 999, padding: "7px 12px", cursor: "pointer" }}>Artış ayarını kaydet</button>
      <span role="status" style={{ color: C.muted, fontSize: 12, marginLeft: 8 }}>{message}</span>
    </Inner>
  </div>;
}
