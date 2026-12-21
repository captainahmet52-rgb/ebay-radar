"use client";

// 3) "Günde kaç ürün?" — varsayılan OTOMATİK: sayı eBay satış limitinden önerilir; elle ayar her zaman görünür (−/+/giriş).
//    Worker sırası (effectiveDailyCap): mağazanın elle değeri → önerilen → kullanıcının genel uploadDailyLimit'i.
//    Kayıt: öneri/elle değer varsa MAĞAZAYA (dailyUploadLimit), yoksa genel limite. Karar: dailyTargetView().

import { useEffect, useState } from "react";
import { dailyTargetView, monthlyLimitUsage } from "@/lib/auto-upload-view";
import { limitSummaryTr } from "@/lib/ebay/upload-plan";
import type { ActionResult } from "./use-settings";
import { patchStorePlan } from "./use-store-profile";
import type { PlanAccount } from "./types";
import { C, Hint, SaveNote, SectionTitle, cardStyle, inputStyle, primaryBtnStyle } from "./styles";

const MIN_DAILY = 1;
const MAX_DAILY = 500;

interface Props {
  account: PlanAccount | null;
  /** Kullanıcının genel günlük limiti (mağaza önerisi yokken geçerli olan). */
  userDailyLimit: number;
  shieldMode: string | null;
  onSaveUserLimit: (n: number) => Promise<ActionResult>;
  onStoreSaved: () => void;
}

const stepBtn: React.CSSProperties = {
  width: 44, height: 44, borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg,
  color: C.text, fontSize: "1.3rem", fontWeight: 700, cursor: "pointer",
};
const linkBtn: React.CSSProperties = {
  background: "none", border: "none", padding: "10px 4px", minHeight: 44, color: C.accent2,
  fontSize: "0.8rem", cursor: "pointer", textDecoration: "underline",
};
const chip: React.CSSProperties = { borderRadius: 20, padding: "2px 10px", fontSize: "0.75rem", fontWeight: 600 };

export function DailyTargetCard({ account, userDailyLimit, shieldMode, onSaveUserLimit, onStoreSaved }: Props) {
  const view = dailyTargetView({
    hasStore: account !== null,
    manual: account?.dailyUploadLimit ?? null,
    recommended: account?.recommendedDailyUpload ?? null,
    userLimit: userDailyLimit,
  });
  const storeBound = view.mode === "auto" || view.mode === "manual";
  const current = view.value ?? userDailyLimit;

  const [value, setValue] = useState(String(current));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => setValue(String(current)), [current, account?.id]);

  const parsed = parseInt(value, 10);
  const valid = Number.isInteger(parsed) && parsed >= MIN_DAILY && parsed <= MAX_DAILY;
  const dirty = valid && parsed !== current;
  const bump = (d: number) => setValue(String(Math.min(MAX_DAILY, Math.max(MIN_DAILY, (valid ? parsed : current) + d))));
  const cancelEdit = () => setValue(String(current));

  async function run(task: () => Promise<ActionResult>) {
    setBusy(true);
    setNote(null);
    const r = await task();
    setNote({ text: r.message, ok: r.ok });
    if (r.ok && storeBound) onStoreSaved();
    setBusy(false);
  }

  const saveValue = () =>
    run(() =>
      storeBound && account
        // Önerilenle aynıysa elle değer yazma — öneriyi izlemeye devam etsin (null = önerilene dön).
        ? patchStorePlan(account.id, { dailyUploadLimit: parsed === view.recommended ? null : parsed })
        : onSaveUserLimit(parsed)
    );
  const resetToRecommended = () => account && run(() => patchStorePlan(account.id, { dailyUploadLimit: null }));

  const usage = account ? monthlyLimitUsage(account.sellingLimitQty, account.activeListings) : null;
  const limitText = account ? limitSummaryTr(account.sellingLimitQty, account.sellingLimitAmount, account.sellingLimitCurrency) : null;

  const hint =
    view.mode === "no-store" ? "eBay mağazanı bağlayınca günlük ürün sayısı eBay limitine göre otomatik ayarlanır."
    : view.mode === "fallback" ? "eBay limitin henüz okunmadı — okununca otomatik ayarlanır."
    : view.mode === "auto" ? (account?.plan?.reasonTr ?? limitText ?? "Sayı eBay satış limitine göre otomatik belirlenir.")
    : "Elle ayarladığın sayı kullanılıyor; istersen eBay limitine göre önerilene dönebilirsin.";

  return (
    <section style={cardStyle} aria-labelledby="daily-title">
      <div id="daily-title"><SectionTitle text="Günde kaç ürün?" /></div>

      {view.mode === "no-store" ? (
        <div style={{ fontSize: "2rem", fontWeight: 800, color: C.text, lineHeight: 1.1 }}>Otomatik</div>
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <button type="button" style={stepBtn} aria-label="Azalt" onClick={() => bump(-1)} disabled={busy}>−</button>
            <input
              type="number" inputMode="numeric" aria-label="Günlük ürün sayısı" min={MIN_DAILY} max={MAX_DAILY}
              value={value} onChange={(e) => setValue(e.target.value)}
              style={{ ...inputStyle, width: 90, minHeight: 44, textAlign: "center", fontSize: "1.6rem", fontWeight: 800, padding: "4px 6px" }}
            />
            <button type="button" style={stepBtn} aria-label="Artır" onClick={() => bump(1)} disabled={busy}>+</button>
            <span style={{ fontSize: "0.8rem", color: C.muted }}>ürün / gün</span>
            {dirty && (
              <>
                <button type="button" style={{ ...primaryBtnStyle, minHeight: 44, opacity: busy ? 0.5 : 1 }} onClick={saveValue} disabled={busy}>
                  Kaydet
                </button>
                <button type="button" style={linkBtn} onClick={cancelEdit} disabled={busy}>Vazgeç</button>
              </>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 6 }}>
            {view.mode === "auto" && (
              <span style={{ ...chip, border: `1px solid ${C.accent}`, background: "var(--octo-50, rgba(0,255,204,0.12))", color: C.accent }}>
                eBay limitine göre önerilen
              </span>
            )}
            {view.mode === "manual" && (
              <span style={{ ...chip, border: `1px solid ${C.accent2}`, color: C.accent }}>Elle ayarlı</span>
            )}
            {view.mode === "manual" && view.recommended !== null && (
              <button type="button" style={{ ...linkBtn, color: C.accent }} onClick={resetToRecommended} disabled={busy}>
                Önerilene dön ({view.recommended})
              </button>
            )}
          </div>
        </>
      )}

      {usage && (
        <div style={{ marginTop: 12 }}>
          <div
            role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.pct}
            aria-label="eBay aylık limit doluluğu"
            style={{ height: 6, borderRadius: 6, background: C.border, overflow: "hidden" }}
          >
            <div style={{ width: `${usage.pct}%`, height: "100%", background: usage.nearLimit ? C.warning : C.accent }} />
          </div>
          <div style={{ fontSize: "0.75rem", color: usage.nearLimit ? C.warning : C.muted, marginTop: 4 }}>
            eBay aylık limit: {usage.used} / {usage.limit} ürün dolu (%{usage.pct})
            {usage.nearLimit && " — limit dolmak üzere, yeni ürün yüklenmez"}
          </div>
        </div>
      )}

      <Hint>{hint}</Hint>
      {shieldMode && shieldMode !== "normal" && (
        <div style={{ fontSize: "0.75rem", color: C.warning, marginTop: 4 }}>
          {shieldMode === "paused"
            ? "Hesap Kalkanı bu mağazada yüklemeyi durdurdu."
            : "Hesap Kalkanı dikkatli modda: günlük yükleme yarıya iner."}
        </div>
      )}
      <SaveNote note={note} />
    </section>
  );
}
