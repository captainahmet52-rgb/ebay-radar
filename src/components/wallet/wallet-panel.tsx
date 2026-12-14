"use client";

import { useState } from "react";
import useSWR from "swr";
import { Wallet, PlusCircle, History, LifeBuoy } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";
import { formatDate, cn } from "@/lib/utils";
import { openSupportChat } from "@/lib/open-support-chat";
import { LEGAL } from "@/lib/site";
import {
  MIN_TOPUP_USD,
  MAX_TOPUP_USD,
  validateTopUpAmount,
  transactionTypeLabel,
} from "@/lib/payments/topup";

interface WalletTx {
  id: string;
  amountUsd: number;
  type: string;
  note: string | null;
  createdAt: string;
}

interface WalletData {
  balanceUsd: number;
  transactions: WalletTx[];
  topUpAvailable: boolean;
}

const PRESETS = [10, 25, 50, 100];
const DEFAULT_VISIBLE_TXS = 10;

function formatSigned(n: number): string {
  const abs = Math.abs(n).toFixed(2);
  return n < 0 ? `-$${abs}` : `+$${abs}`;
}

export function WalletPanel() {
  const { data, isLoading, error } = useSWR<WalletData>("/api/wallet", fetcher);
  const [amount, setAmount] = useState("25");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const providerMissing = data ? !data.topUpAvailable : false;

  async function startTopUp(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const check = validateTopUpAmount(Number(amount));
    if (!check.ok) {
      setMsg({ ok: false, text: check.error });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountUsd: check.amountUsd }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && typeof j.url === "string") {
        window.location.href = j.url;
        return;
      }
      if (j.code === "NO_PROVIDER") {
        setMsg({
          ok: false,
          text: "Online ödeme çok yakında. Şimdilik bakiye yüklemek için destekle iletişime geç.",
        });
      } else {
        setMsg({ ok: false, text: j.error ?? "İşlem başarısız." });
      }
    } catch {
      setMsg({ ok: false, text: "Bağlantı hatası. Tekrar dene." });
    } finally {
      setBusy(false);
    }
  }

  const txs = data?.transactions ?? [];
  const hasMore = txs.length > DEFAULT_VISIBLE_TXS;
  const visibleTxs = showAll ? txs : txs.slice(0, DEFAULT_VISIBLE_TXS);

  return (
    <section id="cuzdan" className="scroll-mt-24 space-y-4">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Wallet className="h-5 w-5 text-violet-400" /> Cüzdan
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Sipariş botu ve ücretli AI işleri bu bakiyeden düşer. İade olursa bakiyene geri döner.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-400">Cüzdan bilgisi yüklenemedi: {error.message}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Bakiye */}
        <Card variant="glow" className="p-4 sm:p-6 lg:col-span-1">
          <p className="text-sm text-slate-400">Mevcut bakiye</p>
          {isLoading ? (
            <div className="shimmer h-12 w-40 rounded mt-2" />
          ) : (
            <p className="text-4xl sm:text-5xl font-black text-white mt-2 tracking-tight">
              ${(data?.balanceUsd ?? 0).toFixed(2)}
            </p>
          )}
        </Card>

        {/* Bakiye yükle */}
        <Card className="p-4 sm:p-6 space-y-4 lg:col-span-2">
          <h3 className="text-lg font-semibold text-white flex items-center gap-2">
            <PlusCircle className="h-5 w-5 text-violet-400" /> Bakiye yükle
          </h3>

          {providerMissing && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
              <p className="text-sm text-amber-200">
                Online ödeme çok yakında. Şimdilik bakiye yüklemek için destekle iletişime geç — ödeme
                onaylanınca bakiyen anında eklenir.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" size="sm" className="min-h-10 sm:min-h-0" onClick={openSupportChat}>
                  <LifeBuoy className="h-4 w-4" /> Destekle iletişime geç
                </Button>
                <a
                  href={`mailto:${LEGAL.supportEmail}?subject=${encodeURIComponent("Bakiye yükleme")}`}
                  className="text-xs text-slate-300 hover:text-white underline"
                >
                  {LEGAL.supportEmail}
                </a>
              </div>
            </div>
          )}

          <form onSubmit={startTopUp} className="space-y-4">
            <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAmount(String(p))}
                  className={cn(
                    "px-3 sm:px-4 py-2.5 sm:py-2 rounded-xl text-sm font-semibold border transition-colors",
                    Number(amount) === p
                      ? "bg-violet-600/30 border-violet-500/60 text-white"
                      : "bg-slate-800/60 border-slate-700/50 text-slate-300 hover:text-white hover:border-slate-600"
                  )}
                >
                  ${p}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="topup-amount" className="text-xs text-slate-400">
                Tutar (USD) — en az ${MIN_TOPUP_USD}, en fazla ${MAX_TOPUP_USD.toLocaleString("en-US")}
              </label>
              <div className="mt-1 flex items-center gap-2 max-w-xs">
                <span className="text-slate-400 text-lg">$</span>
                <input
                  id="topup-amount"
                  type="number"
                  inputMode="decimal"
                  min={MIN_TOPUP_USD}
                  max={MAX_TOPUP_USD}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-slate-800/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                />
              </div>
            </div>

            {msg && (
              <p className={cn("text-sm", msg.ok ? "text-emerald-400" : "text-red-400")}>{msg.text}</p>
            )}

            <Button type="submit" loading={busy} disabled={busy || providerMissing} className="w-full sm:w-auto min-h-11 sm:min-h-0">
              Bakiye yükle
            </Button>
          </form>
        </Card>
      </div>

      {/* Hareketler */}
      <Card className="p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h3 className="text-lg font-semibold text-white flex items-center gap-2">
            <History className="h-5 w-5 text-violet-400" /> Hareketler
          </h3>
          {hasMore && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              aria-expanded={showAll}
              className="text-xs font-semibold text-violet-300 hover:text-white underline underline-offset-2"
            >
              {showAll ? "Son 10'u göster" : `Tümünü göster (${txs.length})`}
            </button>
          )}
        </div>
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="shimmer h-9 rounded w-full" />
            ))}
          </div>
        ) : txs.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">Henüz cüzdan hareketi yok.</p>
        ) : (
          <>
          <ul className="sm:hidden divide-y divide-slate-800/60">
            {visibleTxs.map((t) => (
              <li key={t.id} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-slate-200">{transactionTypeLabel(t.type, t.amountUsd)}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{formatDate(t.createdAt)}</p>
                  {t.note && <p className="text-xs text-slate-400 mt-1 break-words">{t.note}</p>}
                </div>
                <span
                  className={cn(
                    "text-sm font-semibold whitespace-nowrap",
                    t.amountUsd < 0 ? "text-red-400" : "text-emerald-400"
                  )}
                >
                  {formatSigned(t.amountUsd)}
                </span>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-700/50">
                  <th className="py-2 pr-4 font-medium">Tarih</th>
                  <th className="py-2 pr-4 font-medium">Tür</th>
                  <th className="py-2 pr-4 font-medium">Not</th>
                  <th className="py-2 text-right font-medium">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {visibleTxs.map((t) => (
                  <tr key={t.id} className="border-b border-slate-800/60 last:border-0">
                    <td className="py-2.5 pr-4 text-slate-400 whitespace-nowrap">{formatDate(t.createdAt)}</td>
                    <td className="py-2.5 pr-4 text-slate-200 whitespace-nowrap">
                      {transactionTypeLabel(t.type, t.amountUsd)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-400">{t.note ?? "—"}</td>
                    <td
                      className={cn(
                        "py-2.5 text-right font-semibold whitespace-nowrap",
                        t.amountUsd < 0 ? "text-red-400" : "text-emerald-400"
                      )}
                    >
                      {formatSigned(t.amountUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>
    </section>
  );
}
