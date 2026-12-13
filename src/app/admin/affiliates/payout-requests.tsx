"use client";
import { useState } from "react";
import useSWR from "swr";

interface PayoutRow {
  id: string;
  partnerEmail: string;
  amountUsd: number;
  payoutInfo: string;
  note: string | null;
  status: "requested" | "paid" | "rejected";
  adminNote: string | null;
  requestedAt: string;
  decidedAt: string | null;
}

const fetcher = (url: string) => fetch(url).then((r) => r.json()) as Promise<{ data?: PayoutRow[] }>;

const STATUS_LABEL: Record<PayoutRow["status"], string> = {
  requested: "Bekliyor",
  paid: "Ödendi",
  rejected: "Reddedildi",
};

export function PayoutRequests() {
  const { data, mutate, isLoading } = useSWR("/api/admin/partner-payouts", fetcher);
  const [busyId, setBusyId] = useState<string | null>(null);
  const rows = data?.data ?? [];
  const open = rows.filter((r) => r.status === "requested");
  const decided = rows.filter((r) => r.status !== "requested");

  async function decide(row: PayoutRow, decision: "paid" | "rejected") {
    const verb = decision === "paid" ? "ÖDENDİ" : "REDDEDİLDİ";
    if (!confirm(`${row.partnerEmail} — $${row.amountUsd.toFixed(2)} talebi ${verb} olarak işaretlensin mi?`)) return;
    const adminNote = decision === "rejected" ? (prompt("Red nedeni (partnere gösterilir, boş olabilir):") ?? "") : "";
    setBusyId(row.id);
    try {
      const res = await fetch("/api/admin/partner-payouts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payoutId: row.id, decision, adminNote: adminNote || undefined }),
      });
      if (res.ok) mutate();
      else alert((await res.json()).error ?? "Hata");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mt-10">
      <h2 className="text-lg font-bold mb-1">Çekim talepleri</h2>
      <p className="text-sm text-slate-400 mb-3">
        Partner komisyon çekmek isteyince burada görünür. Havaleyi kendin yap, sonra “Ödendi”ye bas.
      </p>

      {isLoading ? (
        <p className="text-slate-400 text-sm">Yükleniyor…</p>
      ) : open.length === 0 ? (
        <p className="text-slate-500 text-sm">Bekleyen talep yok.</p>
      ) : (
        <div className="space-y-3">
          {open.map((r) => (
            <div key={r.id} className="rounded-xl border border-violet-500/30 bg-slate-900/60 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-200">{r.partnerEmail}</p>
                  <p className="text-xs text-slate-500">{new Date(r.requestedAt).toLocaleString("tr-TR")}</p>
                </div>
                <p className="text-2xl font-black text-emerald-400">${r.amountUsd.toFixed(2)}</p>
              </div>
              <p className="text-sm text-slate-300 whitespace-pre-wrap break-words rounded-lg bg-slate-800/70 p-2 font-mono">
                {r.payoutInfo}
              </p>
              {r.note && <p className="text-xs text-slate-400">Partner notu: {r.note}</p>}
              <div className="flex gap-2">
                <button
                  onClick={() => decide(r, "paid")}
                  disabled={busyId === r.id}
                  className="text-xs font-medium px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                >
                  Ödendi
                </button>
                <button
                  onClick={() => decide(r, "rejected")}
                  disabled={busyId === r.id}
                  className="text-xs font-medium px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50"
                >
                  Reddet
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-700/50">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/60 text-slate-400 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Partner</th>
                <th className="px-4 py-2 font-medium">Tutar</th>
                <th className="px-4 py-2 font-medium">Durum</th>
                <th className="px-4 py-2 font-medium">Karar tarihi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {decided.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2 text-slate-300">{r.partnerEmail}</td>
                  <td className="px-4 py-2 text-slate-300">${r.amountUsd.toFixed(2)}</td>
                  <td className={`px-4 py-2 ${r.status === "paid" ? "text-emerald-400" : "text-slate-400"}`}>{STATUS_LABEL[r.status]}</td>
                  <td className="px-4 py-2 text-slate-500">{r.decidedAt ? new Date(r.decidedAt).toLocaleDateString("tr-TR") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
