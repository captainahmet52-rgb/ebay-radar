"use client";

// Elimdekiler: tam telefon (yalnız üstlenene), Ara / WhatsApp, Alarm kur, sonuç formu.
import { useState } from "react";
import { BellPlus, CalendarClock, Loader2, MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { MARKET_LABEL, OUTCOME_LABEL, normalizePhone, type LeadMarket, type Outcome } from "@/lib/kaptan/sales-core";
import type { MyLead } from "@/lib/kaptan/sales";
import { CARD, GHOST_BTN, GRADIENT_BTN, INPUT } from "../_components/ui";
import { CHIP, errText, fmtDay, fmtDateTime, requestJson } from "../_components/client";
import { AlarmForm } from "./alarm-form";
import { ResultForm } from "./result-form";

function PhoneAdder({ leadId, onDone }: { leadId: string; onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!normalizePhone(phone)) return setErr("Telefon 10-15 haneli olmalı (ülke koduyla)");
    setBusy(true);
    setErr(null);
    try {
      await requestJson(`/api/partner/sales/leads/${leadId}`, "POST", { action: "phone", phone });
      onDone();
    } catch (e) {
      setErr(errText(e, "Kaydedilemedi"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <p className="text-xs text-amber-300">Bu kayıtta telefon yok — müşteriden öğrenince buraya yaz:</p>
      <div className="flex gap-2">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="905551234567" className={cn(INPUT, "flex-1 font-mono")} inputMode="tel" />
        <button onClick={() => void save()} disabled={busy} className={GHOST_BTN}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Kaydet"}
        </button>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}

function LeadHeader({ lead, digits, showAlarm, onAlarm }: { lead: MyLead; digits: string | null; showAlarm: boolean; onAlarm: () => void }) {
  const display = lead.name || lead.email || "İsimsiz";
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-lg font-black break-words">{display}</p>
        {digits ? <p className="font-mono text-slate-300">+{digits}</p> : null}
        {lead.email && lead.name ? <p className="text-xs text-slate-500 break-all">{lead.email}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {digits && (
          <>
            <a href={`tel:+${digits}`} className={GRADIENT_BTN}>
              <Phone className="w-4 h-4" /> Ara
            </a>
            <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className={cn(GHOST_BTN, "text-emerald-300")}>
              <MessageCircle className="w-4 h-4" /> WhatsApp
            </a>
          </>
        )}
        <button onClick={onAlarm} className={cn(GHOST_BTN, showAlarm && "border-fuchsia-500/60")}>
          <BellPlus className="w-4 h-4" /> Alarm kur
        </button>
      </div>
    </div>
  );
}

function CallHistory({ calls }: { calls: MyLead["calls"] }) {
  if (calls.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Önceki görüşmeler</p>
      {calls.map((c) => (
        <p key={c.id} className="text-xs text-slate-400">
          {fmtDateTime(c.createdAt)} · <b className="text-slate-200">{OUTCOME_LABEL[c.outcome as Outcome] ?? c.outcome}</b>
          {c.note ? ` — ${c.note}` : ""}
        </p>
      ))}
    </div>
  );
}

export function LeadCard({ lead, onChanged }: { lead: MyLead; onChanged: () => void }) {
  const [showForm, setShowForm] = useState(lead.status !== "appointment");
  const [showAlarm, setShowAlarm] = useState(false);
  const digits = lead.phone ? normalizePhone(lead.phone) : null;
  const market = MARKET_LABEL[lead.market as LeadMarket] ?? lead.market;

  return (
    <div className={cn(CARD, "space-y-3")}>
      <LeadHeader lead={lead} digits={digits} showAlarm={showAlarm} onAlarm={() => setShowAlarm((v) => !v)} />
      <div className="flex flex-wrap gap-1.5">
        <span className={CHIP}>{market}</span>
        <span className={CHIP}>{lead.sourceText}</span>
        <span className={CHIP}>{lead.round}. tur</span>
        <span className={CHIP}>{fmtDay(lead.createdAt)}</span>
      </div>

      {!digits && <PhoneAdder leadId={lead.id} onDone={onChanged} />}

      {lead.customerNote && (
        <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-violet-300">Müşterinin kendi yazdığı</p>
          <p className="text-sm text-slate-200 whitespace-pre-wrap mt-1">{lead.customerNote}</p>
        </div>
      )}

      <CallHistory calls={lead.calls} />

      {lead.status === "appointment" && lead.appointmentAt && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-200 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CalendarClock className="w-4 h-4" /> Randevu: {fmtDateTime(lead.appointmentAt)} — vakti gelince hatırlatılır
          </span>
          {!showForm && (
            <button onClick={() => setShowForm(true)} className="text-xs font-bold underline">
              Erken görüştüm — sonuç bildir
            </button>
          )}
        </div>
      )}

      {showAlarm && <AlarmForm leadId={lead.id} leadName={lead.name} onDone={() => setShowAlarm(false)} />}
      {showForm && <ResultForm leadId={lead.id} round={lead.round} onDone={onChanged} />}
    </div>
  );
}
