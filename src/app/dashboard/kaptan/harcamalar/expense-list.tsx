"use client";

// Harcama listesi (yeniden eskiye). Admin: iade bekleyende "İade edildi" / "Reddet".
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { ExpenseView } from "@/lib/kaptan/expenses";

const STATUS: Record<string, { text: string; cls: string }> = {
  pending_refund: { text: "İade bekliyor", cls: "text-amber-300 bg-amber-500/10 border-amber-500/30" },
  refunded: { text: "İade edildi", cls: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" },
  rejected: { text: "Reddedildi", cls: "text-rose-300 bg-rose-500/10 border-rose-500/30" },
  company: { text: "Şirket", cls: "text-slate-300 bg-slate-700/40 border-slate-600" },
};
const KIND: Record<string, string> = { vds: "VDS / sunucu", chatgpt: "ChatGPT hesabı", proxy: "Proxy", other: "Diğer" };

export function ExpenseList({ expenses, isAdmin, onDecided }: { expenses: ExpenseView[]; isAdmin: boolean; onDecided: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function decide(id: string, decision: "refunded" | "rejected") {
    setBusyId(id);
    setErr(null);
    const r = await fetch(`/api/kaptan/expenses/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    if (!r.ok) setErr(((await r.json().catch(() => ({}))) as { error?: string }).error || "İşlem yapılamadı");
    setBusyId(null);
    onDecided();
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-slate-300">📚 Harcamalar ({expenses.length})</p>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {expenses.length === 0 ? (
        <p className="text-sm text-slate-400">Henüz harcama yok.</p>
      ) : (
        <div className="rounded-xl border border-slate-800 divide-y divide-slate-800 bg-slate-900/60">
          {expenses.map((e) => {
            const st = STATUS[e.status] ?? STATUS.company;
            return (
              <div key={e.id} className="p-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {e.amountUsd.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ <span className="font-normal text-slate-300">· {e.description}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {new Date(`${e.spentOn}T12:00:00Z`).toLocaleDateString("tr-TR")} · {KIND[e.kind] ?? e.kind}
                    {e.serverName && ` · ${e.serverName}`}
                    {e.paidBy === "self" ? " · kendi cebinden" : " · şirket ödedi"}
                    {isAdmin && e.userEmail && ` · ${e.userEmail}`}
                  </p>
                </div>
                <span className={cn("text-[11px] font-bold px-2 py-0.5 rounded-full border", st.cls)}>{st.text}</span>
                {isAdmin && e.status === "pending_refund" && (
                  <div className="flex gap-2">
                    <button disabled={busyId === e.id} onClick={() => void decide(e.id, "refunded")} className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50">
                      İade edildi
                    </button>
                    <button disabled={busyId === e.id} onClick={() => void decide(e.id, "rejected")} className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-rose-600 disabled:opacity-50">
                      Reddet
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
