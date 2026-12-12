"use client";

// Yalnız admin: bütün üstlenilmiş numaralar, kim aldı, havuza geri koy.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { MARKET_LABEL, type LeadMarket } from "@/lib/kaptan/sales-core";
import { BTN_GHOST, CARD, CHIP, fmtDateTime, postJson, type AdminClaimedLead } from "./shared";

export function AdminClaimed({ leads, onChanged }: { leads: AdminClaimedLead[]; onChanged: () => void }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function release(id: string) {
    setBusyId(id);
    setErr(null);
    try {
      await postJson(`/api/kaptan/sales/leads/${id}`, { action: "release" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Havuza konamadı");
    } finally {
      setBusyId(null);
      onChanged();
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Üstlenilen numaralar — yönetici ({leads.length})</h2>
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {leads.length === 0 ? (
        <p className="text-sm text-slate-500">Şu an kimsenin elinde numara yok.</p>
      ) : (
        <div className={cn(CARD, "divide-y divide-slate-800")}>
          {leads.map((l) => (
            <div key={l.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-bold">{l.name || "İsimsiz"}</span>
              {l.phoneMasked && <span className="font-mono text-xs text-slate-400">{l.phoneMasked}</span>}
              <span className={CHIP}>{MARKET_LABEL[l.market as LeadMarket] ?? l.market}</span>
              <span className="text-xs text-slate-400">
                {l.claimedBy}
                {l.claimedAt ? ` · ${fmtDateTime(l.claimedAt)}` : ""}
                {l.status === "appointment" && l.appointmentAt ? ` · randevu ${fmtDateTime(l.appointmentAt)}` : ""}
              </span>
              <button onClick={() => void release(l.id)} disabled={busyId !== null} className={cn(BTN_GHOST, "ml-auto py-1 text-xs")}>
                {busyId === l.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Havuza geri koy
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
