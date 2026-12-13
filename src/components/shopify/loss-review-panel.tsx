"use client";

import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

/** Zararına sipariş: satıcı "yine de otomatik ver" ya da "elle vereceğim" seçer. */
export function LossReviewPanel({
  orderId,
  message,
  onChanged,
}: {
  orderId: string;
  message: string | null;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<"" | "approve_loss" | "manual">("");
  const [err, setErr] = useState("");

  async function decide(action: "approve_loss" | "manual") {
    if (action === "approve_loss" && !confirm("Bu sipariş zararına verilecek ve tutar bakiyenden düşecek. Emin misin?")) return;
    setBusy(action); setErr("");
    try {
      const res = await fetch(`/api/shopify/orders/${orderId}/auto-fulfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error ?? "Kaydedilemedi — tekrar dene"); return; }
      onChanged();
    } catch {
      setErr("Bağlantı hatası — tekrar dene");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mt-3 rounded-xl p-3"
      style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.3)" }}>
      <p className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
        <AlertTriangle className="h-3.5 w-3.5" /> Bu sipariş zararına — otomatik verilmedi
      </p>
      {message && <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">{message}</p>}
      <div className="flex flex-wrap gap-2 mt-2.5">
        <button
          onClick={() => decide("approve_loss")}
          disabled={Boolean(busy)}
          className="text-xs font-bold rounded-lg px-3 py-2.5 sm:py-2 text-black bg-amber-400 hover:bg-amber-300 disabled:opacity-50 transition-colors"
        >
          {busy === "approve_loss" ? <Loader2 className="h-3.5 w-3.5 animate-spin inline" /> : "Yine de otomatik ver"}
        </button>
        <button
          onClick={() => decide("manual")}
          disabled={Boolean(busy)}
          className="text-xs font-bold rounded-lg px-3 py-2.5 sm:py-2 text-white bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50 transition-colors"
        >
          {busy === "manual" ? <Loader2 className="h-3.5 w-3.5 animate-spin inline" /> : "Elle vereceğim"}
        </button>
      </div>
      {err && <p className="text-xs text-red-400 mt-2">{err}</p>}
    </div>
  );
}
