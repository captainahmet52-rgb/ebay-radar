"use client";
import { useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { formatDate, cn } from "@/lib/utils";
import { transactionTypeLabel } from "@/lib/payments/topup";

interface TopUpRow {
  id: string;
  email: string;
  amountUsd: number;
  type: string;
  note: string | null;
  createdAt: string;
}

export default function AdminWalletPage() {
  const { data, mutate, isLoading } = useSWR<{ data: TopUpRow[] }>("/api/admin/credit", fetcher);
  const [email, setEmail] = useState("");
  const [amount, setAmount] = useState("");
  const [isCorrection, setIsCorrection] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const rows = data?.data ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setMsg({ ok: false, text: "Tutar sıfırdan büyük olmalı (çıkarmak için düzeltme anahtarını aç)." });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/credit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          amountUsd: isCorrection ? -value : value,
          note: note.trim() || (isCorrection ? "Admin düzeltme" : undefined),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({
          ok: true,
          text: `${isCorrection ? "Düşüldü" : "Yüklendi"}. Yeni bakiye: $${Number(j.balanceUsd).toFixed(2)}`,
        });
        setAmount("");
        setNote("");
        mutate();
      } else {
        setMsg({ ok: false, text: j.error ?? "İşlem başarısız." });
      }
    } catch {
      setMsg({ ok: false, text: "Bağlantı hatası." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Cüzdan Yükleme</h1>
        <p className="text-sm text-slate-400 mt-1">
          Ödeme onaylanınca müşterinin bakiyesini buradan ekle. Hatalı yüklemeyi &quot;düzeltme&quot; ile geri al.
        </p>
      </div>

      <form
        onSubmit={submit}
        className="bg-slate-900/50 border border-slate-700/50 rounded-2xl p-6 space-y-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="w-email" className="text-xs text-slate-400">Kullanıcı e-postası</label>
            <input
              id="w-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full bg-slate-800/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
            />
          </div>
          <div>
            <label htmlFor="w-amount" className="text-xs text-slate-400">Tutar ($)</label>
            <input
              id="w-amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full bg-slate-800/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
            />
          </div>
          <div>
            <label htmlFor="w-note" className="text-xs text-slate-400">Not (isteğe bağlı)</label>
            <input
              id="w-note"
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ör. Havale / Papara referansı"
              className="mt-1 w-full bg-slate-800/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4 accent-red-500"
            checked={isCorrection}
            onChange={(e) => setIsCorrection(e.target.checked)}
          />
          düzeltme (çıkar) — tutarı bakiyeden düşer
        </label>

        {msg && <p className={cn("text-sm", msg.ok ? "text-emerald-400" : "text-red-400")}>{msg.text}</p>}

        <button
          type="submit"
          disabled={busy}
          className={cn(
            "px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-50 transition-colors",
            isCorrection
              ? "bg-red-600 hover:bg-red-500"
              : "bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500"
          )}
        >
          {busy ? "İşleniyor…" : isCorrection ? "Bakiyeden düş" : "Bakiye yükle"}
        </button>
      </form>

      <div className="bg-slate-900/50 border border-slate-700/50 rounded-2xl p-6">
        <h2 className="text-lg font-semibold text-white mb-4">Son 50 yükleme / düzeltme</h2>
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="shimmer h-9 rounded w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">Henüz yükleme yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-700/50">
                  <th className="py-2 pr-4 font-medium">Tarih</th>
                  <th className="py-2 pr-4 font-medium">Tür</th>
                  <th className="py-2 pr-4 font-medium">Kullanıcı</th>
                  <th className="py-2 pr-4 font-medium">Not</th>
                  <th className="py-2 text-right font-medium">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-800/60 last:border-0">
                    <td className="py-2.5 pr-4 text-slate-400 whitespace-nowrap">{formatDate(r.createdAt)}</td>
                    <td className="py-2.5 pr-4 text-slate-300 whitespace-nowrap">{transactionTypeLabel(r.type, r.amountUsd)}</td>
                    <td className="py-2.5 pr-4 text-slate-200">{r.email}</td>
                    <td className="py-2.5 pr-4 text-slate-400">{r.note ?? "—"}</td>
                    <td
                      className={cn(
                        "py-2.5 text-right font-semibold whitespace-nowrap",
                        r.amountUsd < 0 ? "text-red-400" : "text-emerald-400"
                      )}
                    >
                      {r.amountUsd < 0 ? "-" : "+"}${Math.abs(r.amountUsd).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
