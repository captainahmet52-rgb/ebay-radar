"use client";

// 3) "Günde kaç ürün?" — worker'ın gerçekten okuduğu günlük tavana bağlıdır (effectiveDailyCap):
//    mağazanın elle değeri → eBay limitinden önerilen → kullanıcının genel uploadDailyLimit'i.
//    Mağazanın önerisi/elle değeri varsa kayıt MAĞAZAYA (dailyUploadLimit) gider; yoksa genel limite.

import { useEffect, useState } from "react";
import { monthlyLimitUsage } from "@/lib/auto-upload-view";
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

export function DailyTargetCard({ account, userDailyLimit, shieldMode, onSaveUserLimit, onStoreSaved }: Props) {
  const manual = account?.dailyUploadLimit ?? null;
  const recommended = account?.recommendedDailyUpload ?? null;
  const storeBound = account !== null && (manual !== null || recommended !== null);
  const current = storeBound ? (manual ?? recommended ?? userDailyLimit) : userDailyLimit;

  const [value, setValue] = useState(String(current));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => setValue(String(current)), [current, account?.id]);

  const parsed = parseInt(value, 10);
  const valid = Number.isInteger(parsed) && parsed >= MIN_DAILY && parsed <= MAX_DAILY;
  const dirty = valid && parsed !== current;
  const bump = (d: number) => setValue(String(Math.min(MAX_DAILY, Math.max(MIN_DAILY, (valid ? parsed : current) + d))));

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
        ? patchStorePlan(account.id, { dailyUploadLimit: parsed === recommended ? null : parsed })
        : onSaveUserLimit(parsed)
    );
  const resetToRecommended = () => account && run(() => patchStorePlan(account.id, { dailyUploadLimit: null }));

  const usage = account ? monthlyLimitUsage(account.sellingLimitQty, account.activeListings) : null;
  const limitText = account ? limitSummaryTr(account.sellingLimitQty, account.sellingLimitAmount, account.sellingLimitCurrency) : null;
  const followingRecommended = storeBound && manual === null && recommended !== null;

  return (
    <section style={cardStyle} aria-labelledby="daily-title">
      <div id="daily-title"><SectionTitle text="Günde kaç ürün?" /></div>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <button type="button" style={stepBtn} aria-label="Azalt" onClick={() => bump(-1)} disabled={busy}>−</button>
        <input
          type="number" inputMode="numeric" aria-label="Günlük ürün sayısı" min={MIN_DAILY} max={MAX_DAILY}
          value={value} onChange={(e) => setValue(e.target.value)}
          style={{ ...inputStyle, width: 90, textAlign: "center", fontSize: "1.6rem", fontWeight: 800, padding: "4px 6px" }}
        />
        <button type="button" style={stepBtn} aria-label="Artır" onClick={() => bump(1)} disabled={busy}>+</button>
        <button type="button" style={{ ...primaryBtnStyle, opacity: !dirty || busy ? 0.5 : 1 }} onClick={saveValue} disabled={!dirty || busy}>
          Kaydet
        </button>
      </div>

      {recommended !== null && (
        <button
          type="button"
          onClick={resetToRecommended}
          disabled={busy || followingRecommended}
          aria-pressed={followingRecommended}
          title={followingRecommended ? "Şu an önerilen değer kullanılıyor" : "Önerilen değere dön"}
          style={{
            marginTop: 10, borderRadius: 20, padding: "3px 12px", fontSize: "0.78rem", fontWeight: 600,
            border: `1px solid ${followingRecommended ? C.accent : C.border}`,
            background: followingRecommended ? "rgba(0,255,204,0.12)" : "transparent",
            color: followingRecommended ? C.accent : C.accent2,
            cursor: busy || followingRecommended ? "default" : "pointer",
          }}
        >
          Önerilen: {recommended}
        </button>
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

      <Hint>
        {!account
          ? "Henüz eBay mağazası bağlı değil. Bağlayınca eBay limitine göre öneri çıkar; şimdilik bu sayı geçerli."
          : storeBound
            ? (account.plan?.reasonTr ?? limitText ?? "Sayıyı değiştirirsen öneri yerine senin değerin kullanılır.")
            : "eBay limitin henüz okunmadı — şimdilik genel günlük limit geçerli (limiti okunmayan mağazalar bu sayıyı paylaşır)."}
      </Hint>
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
