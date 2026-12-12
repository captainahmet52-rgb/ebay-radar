"use client";

// Mağaza başına yükleme stratejisi: fiyat sırası, onay modu, otomatik günlük artış + eBay Mağaza
// paketi bilgisi (yalnız bilgilendirme — hiçbir şey satın alınmaz). Veri upload-plan API'sinden.

import { useEffect, useState } from "react";
import useSWR from "swr";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { AUTO_INCREASE_HARD_CAP, STRATEGY_LABEL_TR, type PriceStrategy } from "@/lib/ebay/upload-strategy";
import { STORE_TIER_LABEL_TR } from "@/lib/ebay/store-subscription";

const STRATEGIES: PriceStrategy[] = ["cheap", "mixed", "expensive"];
const inputCls =
  "bg-slate-800/60 border border-slate-600/60 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500";

type Patch = Record<string, unknown>;

function AutoIncrease({ view, busy, onSave }: { view: UploadProfileView; busy: boolean; onSave: (p: Patch) => void }) {
  const ai = view.profile.autoIncrease;
  const [enabled, setEnabled] = useState(ai.enabled);
  const [days, setDays] = useState(String(ai.everyDays));
  const [mode, setMode] = useState(ai.mode);
  const [value, setValue] = useState(String(ai.value));
  const [max, setMax] = useState(String(ai.max));

  useEffect(() => {
    setEnabled(ai.enabled);
    setDays(String(ai.everyDays));
    setMode(ai.mode);
    setValue(String(ai.value));
    setMax(String(ai.max));
  }, [ai.enabled, ai.everyDays, ai.mode, ai.value, ai.max]);

  const nDays = parseInt(days, 10);
  const nValue = parseFloat(value.replace(",", "."));
  const nMax = parseInt(max, 10);
  const valid =
    Number.isInteger(nDays) && nDays >= 1 && nDays <= 30 &&
    Number.isFinite(nValue) && nValue >= 0.1 && nValue <= 100 &&
    Number.isInteger(nMax) && nMax >= 1 && nMax <= AUTO_INCREASE_HARD_CAP;

  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="accent-violet-500" />
        Günlük yüklemeyi otomatik artır
      </label>
      <p className="text-xs text-slate-400">
        Yalnız otomasyon çalışırken, her {days || "N"} günde bir hedef büyür; eBay limit odası ve paket kotanı asla aşmaz.
      </p>
      {enabled && (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="text-xs text-slate-400 block mb-1">Her (gün)</label>
            <input className={`${inputCls} w-20`} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-slate-400 block mb-1">Yöntem</label>
            <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as "add" | "multiply")}>
              <option value="add">Ekle (+)</option>
              <option value="multiply">Çarp (×)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-slate-400 block mb-1">{mode === "add" ? "Eklenecek" : "Çarpan"}</label>
            <input className={`${inputCls} w-20`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-slate-400 block mb-1">Üst sınır (en çok {AUTO_INCREASE_HARD_CAP})</label>
            <input className={`${inputCls} w-24`} inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />
          </div>
        </div>
      )}
      <Button
        size="sm"
        disabled={busy || (enabled && !valid)}
        onClick={() =>
          onSave(
            enabled
              ? { autoIncreaseEnabled: true, autoIncreaseEveryDays: nDays, autoIncreaseMode: mode, autoIncreaseValue: nValue, autoIncreaseMax: nMax }
              : { autoIncreaseEnabled: false }
          )
        }
      >
        Artış ayarını kaydet
      </Button>
    </div>
  );
}

export function StrategyPanel({ accountId }: { accountId: string }) {
  const { data, error, mutate } = useSWR<{ data: UploadProfileView }>(`/api/ebay/accounts/${accountId}/upload-plan`, fetcher, {
    revalidateOnFocus: false,
  });
  const view = data?.data;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(patch: Patch) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${accountId}/upload-plan`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      setMsg("Kaydedildi ✓");
      await mutate();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-xs text-amber-300">Strateji bilgisi alınamadı: {error.message}</p>;
  if (!view) return <p className="text-xs text-slate-400">Yükleniyor…</p>;

  const shield = view.account.shieldMode;
  const tier = view.subscription.tier;
  const adv = view.subscription.advice;

  return (
    <div className="space-y-4 border-t border-slate-700/50 pt-3">
      {shield !== "normal" && (
        <p className="text-xs text-amber-300 flex items-start gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          {shield === "paused" ? "Hesap Kalkanı yüklemeyi DURDURDU" : "Hesap Kalkanı dikkatli modda: günlük yükleme yarıya indi"}
          {view.account.shieldReason ? ` — ${view.account.shieldReason}` : ""}
        </p>
      )}

      {view.plan.recommended && (
        <p className="text-xs text-slate-400">
          {view.plan.recommended.reasonTr}
          {view.plan.recommended.monthlyCap !== null && ` · ay sonuna göre günlük sınır ${view.plan.recommended.monthlyCap}`}
        </p>
      )}

      <div>
        <p className="text-sm font-semibold text-slate-200 mb-1">Fiyat sırası</p>
        <div className="flex flex-wrap gap-1.5">
          {STRATEGIES.map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => save({ uploadPriceStrategy: s })}
              className={`rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:opacity-40 ${
                view.profile.uploadPriceStrategy === s
                  ? "border-violet-500/70 bg-violet-500/15 text-white"
                  : "border-slate-700/60 text-slate-300 hover:border-violet-500/40"
              }`}
            >
              {STRATEGY_LABEL_TR[s]}
            </button>
          ))}
        </div>
        {view.plan.strategyHint && <p className="text-xs text-violet-300 mt-1.5">{view.plan.strategyHint}</p>}
      </div>

      <div>
        <p className="text-sm font-semibold text-slate-200 mb-1">Onay modu</p>
        <select
          className={inputCls}
          value={view.profile.uploadApprovalMode}
          disabled={busy}
          onChange={(e) => save({ uploadApprovalMode: e.target.value })}
        >
          <option value="auto">Otomatik — hazırlanan ilan doğrudan eBay&apos;e gider</option>
          <option value="manual">Önce ben onaylayayım — ilanlar bekler</option>
        </select>
        {view.pendingApprovals > 0 && (
          <p className="text-xs text-amber-300 mt-1">{view.pendingApprovals} ilan onayını bekliyor (aşağıdaki listeden onayla).</p>
        )}
      </div>

      <AutoIncrease view={view} busy={busy} onSave={save} />

      <div className="rounded-lg border border-slate-700/50 bg-slate-800/20 p-3 space-y-1">
        <p className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
          <ArrowUpRight className="h-4 w-4 text-violet-400" /> eBay Mağaza paketi
          <span className="text-xs font-normal text-slate-400">({tier ? STORE_TIER_LABEL_TR[tier] : "henüz okunmadı"})</span>
        </p>
        {adv ? (
          <p className="text-xs text-slate-300">{adv.textTr}</p>
        ) : (
          <p className="text-xs text-slate-500">Paket bilgisi günlük yenilemede okunur.</p>
        )}
        <p className="text-[11px] text-slate-500">
          Yalnız bilgi — hiçbir paket satın alınmaz/yükseltilmez. Ücretsiz ilan sayıları: {view.subscription.disclaimer}.
        </p>
      </div>
      {msg && <p className="text-xs text-slate-300">{msg}</p>}
    </div>
  );
}
