"use client";

// Mağaza başına önerilen günlük yükleme planı kartları (eBay satış limitine göre).
// Öneri otomatik uygulanır; satıcı isterse sayıyı değiştirir, "Önerilene dön" ile geri alır.

import { useEffect, useState } from "react";
import useSWR from "swr";
import { motion } from "framer-motion";
import { Gauge, Store, AlertCircle, ChevronDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import {
  isMarketplaceDisabled,
  MARKETPLACE_DISABLED_MESSAGE,
} from "@/lib/ebay-markets";
import { formatMoneyTr, recommendationLineTr } from "@/lib/ebay/upload-plan";
import { StrategyPanel } from "./strategy-panel";

interface PlanAccount {
  id: string;
  ebayUserId: string;
  marketplace: string;
  isActive: boolean;
  sellingLimitQty: number | null;
  sellingLimitAmount: number | null;
  sellingLimitCurrency: string | null;
  recommendedDailyUpload: number | null;
  dailyUploadLimit: number | null;
  activeListings: number;
  plan: { reasonTr: string; maxItemPriceHint: number | null } | null;
}

function StorePlanCard({ account, onSaved }: { account: PlanAccount; onSaved: () => void }) {
  const [value, setValue] = useState<string>(String(account.dailyUploadLimit ?? account.recommendedDailyUpload ?? ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showStrategy, setShowStrategy] = useState(false);

  // Sunucudaki değer değişince (kaydet / önerilene dön) input'u eşitle
  useEffect(() => {
    setValue(String(account.dailyUploadLimit ?? account.recommendedDailyUpload ?? ""));
  }, [account.dailyUploadLimit, account.recommendedDailyUpload]);

  const disabled = isMarketplaceDisabled(account.marketplace);
  const line = recommendationLineTr(account);
  const isManual = account.dailyUploadLimit !== null;

  async function save(next: number | null) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/ebay/accounts/${account.id}/upload-plan`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyUploadLimit: next }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      setMsg(next === null ? "Öneriye dönüldü ✓" : "Kaydedildi ✓");
      onSaved();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  const parsed = parseInt(value, 10);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= 500;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <Card variant="glow" className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold text-white flex items-center gap-2">
            <Store className="h-4 w-4 text-violet-400" /> {account.ebayUserId}
          </p>
          {!account.isActive && <span className="text-xs text-slate-400">Pasif</span>}
        </div>

        {disabled ? (
          <p className="text-xs text-amber-300/90 flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5" /> {MARKETPLACE_DISABLED_MESSAGE}
          </p>
        ) : line ? (
          <>
            <p className="text-sm text-slate-200">
              {line}
              {!isManual && <span className="text-slate-400"> — ayarlandı, istersen değiştirebilirsin</span>}
            </p>
            <p className="text-xs text-slate-400">{account.plan?.reasonTr}</p>
            {account.plan?.maxItemPriceHint ? (
              <p className="text-xs text-slate-500">
                Ürün başına ortalama tutar tavanı yaklaşık {formatMoneyTr(account.plan.maxItemPriceHint, account.sellingLimitCurrency)}.
              </p>
            ) : null}
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Günlük yükleme (ürün)</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  className="w-28 bg-slate-800/60 border border-slate-600/60 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500"
                />
              </div>
              <Button size="sm" onClick={() => save(parsed)} loading={busy} disabled={!valid || busy}>
                Kaydet
              </Button>
              {isManual && (
                <Button size="sm" variant="ghost" onClick={() => save(null)} disabled={busy}>
                  <Gauge className="h-3.5 w-3.5" /> Önerilene dön
                </Button>
              )}
            </div>
            {isManual && (
              <p className="text-xs text-violet-300/80">Elle ayarlandı: günde {account.dailyUploadLimit} ürün.</p>
            )}
          </>
        ) : (
          <p className="text-xs text-slate-400">
            eBay limitin henüz okunmadı (günlük yenilemede okunur) — şimdilik genel günlük limitin kullanılıyor.
          </p>
        )}
        {msg && <p className="text-xs text-slate-300">{msg}</p>}
        {!disabled && (
          <>
            <button
              type="button"
              onClick={() => setShowStrategy((v) => !v)}
              className="flex items-center gap-1 text-xs text-violet-300 hover:text-violet-200"
            >
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showStrategy ? "rotate-180" : ""}`} />
              Yükleme stratejisi (fiyat sırası, onay, otomatik artış, mağaza paketi)
            </button>
            {showStrategy && <StrategyPanel accountId={account.id} />}
          </>
        )}
      </Card>
    </motion.div>
  );
}

export function StorePlans() {
  const { data, mutate } = useSWR<{ data: PlanAccount[] }>("/api/ebay/accounts", fetcher);
  const accounts = data?.data ?? [];
  if (accounts.length === 0) return null;

  return (
    <div className="mb-4">
      <h6 className="text-sm font-bold text-white mb-2 flex items-center gap-2">
        <Gauge className="h-4 w-4 text-violet-400" /> Mağaza başına günlük yükleme planı
      </h6>
      <div className="grid gap-3 sm:grid-cols-2">
        {accounts.map((a) => (
          <StorePlanCard key={a.id} account={a} onSaved={() => mutate()} />
        ))}
      </div>
    </div>
  );
}
