"use client";

// Elimdeki numaralar: tam telefon (yalnız üstlenene), Ara / WhatsApp, görüşme sonucu formu.
import { useState } from "react";
import { CalendarClock, Loader2, MessageCircle, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { MARKET_LABEL, OUTCOMES, OUTCOME_LABEL, normalizePhone, type LeadMarket, type Outcome } from "@/lib/kaptan/sales-core";
import { BTN_GHOST, BTN_PRIMARY, CARD, CHIP, INPUT, fmtDate, fmtDateTime, postJson, type MyLead } from "./shared";

const OUTCOME_TONE: Record<Outcome, string> = {
  no_answer: "border-slate-600 text-slate-200",
  appointment: "border-sky-500/50 text-sky-300",
  sold: "border-emerald-500/50 text-emerald-300",
  not_interested: "border-rose-500/40 text-rose-300",
  call_back: "border-amber-500/40 text-amber-300",
  wrong_number: "border-slate-600 text-slate-300",
};

function toLocalInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function PhoneAdder({ leadId, onDone }: { leadId: string; onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!normalizePhone(phone)) return setErr("Telefon 10-15 haneli olmalı (ülke koduyla)");
    setBusy(true);
    setErr(null);
    try {
      await postJson(`/api/kaptan/sales/leads/${leadId}`, { action: "phone", phone });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <p className="text-xs text-amber-300">Bu kayıtta telefon yok — müşteriden öğrenince buraya yaz:</p>
      <div className="flex gap-2">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="905551234567" className={cn(INPUT, "flex-1 font-mono")} inputMode="tel" />
        <button onClick={() => void save()} disabled={busy} className={BTN_GHOST}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Kaydet"}
        </button>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}

function ResultForm({ lead, onDone }: { lead: MyLead; onDone: () => void }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [appt, setAppt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    if (!outcome) return setErr("Önce sonucu seç");
    if (outcome === "appointment" && !appt) return setErr("Randevu için tarih ve saat seç");
    setBusy(true);
    setErr(null);
    try {
      await postJson(`/api/kaptan/sales/leads/${lead.id}`, {
        action: "outcome",
        outcome,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(outcome === "appointment" ? { appointmentAt: new Date(appt).toISOString() } : {}),
      });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  const minAppt = toLocalInputValue(new Date(Date.now() + 60_000));
  return (
    <div className="rounded-lg border border-slate-700/60 bg-slate-950/40 p-3 space-y-3">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Görüşme sonucu</p>
      <div className="flex flex-wrap gap-2">
        {OUTCOMES.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setOutcome(o)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors",
              OUTCOME_TONE[o],
              outcome === o ? "bg-violet-600/30 ring-1 ring-violet-400" : "bg-slate-900/60 hover:bg-slate-800"
            )}
          >
            {OUTCOME_LABEL[o]}
          </button>
        ))}
      </div>
      {outcome === "appointment" && (
        <label className="block text-xs text-slate-400">
          Randevu zamanı (en fazla 60 gün sonrası)
          <input type="datetime-local" min={minAppt} value={appt} onChange={(e) => setAppt(e.target.value)} className={cn(INPUT, "mt-1 block")} />
        </label>
      )}
      {outcome === "no_answer" && lead.round >= 3 && (
        <p className="text-xs text-amber-300">Bu son tur — açmadı derseniz numara kaybedilmiş sayılır.</p>
      )}
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={500}
        placeholder="Not (isteğe bağlı)"
        className={cn(INPUT, "w-full resize-none")}
      />
      {err && <p className="text-sm text-rose-300">{err}</p>}
      <button onClick={() => void submit()} disabled={busy || !outcome} className={BTN_PRIMARY}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Sonucu bildir
      </button>
    </div>
  );
}

function LeadCard({ lead, onChanged }: { lead: MyLead; onChanged: () => void }) {
  const [showForm, setShowForm] = useState(lead.status !== "appointment");
  const digits = lead.phone ? normalizePhone(lead.phone) : null;
  const market = MARKET_LABEL[lead.market as LeadMarket] ?? lead.market;
  const display = lead.name || lead.email || "İsimsiz";

  return (
    <div className={cn(CARD, "p-4 space-y-3")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-black">{display}</p>
          {digits ? <p className="font-mono text-slate-300">+{digits}</p> : null}
          {lead.email && lead.name ? <p className="text-xs text-slate-500">{lead.email}</p> : null}
        </div>
        {digits && (
          <div className="flex gap-2">
            <a href={`tel:+${digits}`} className={BTN_PRIMARY}>
              <Phone className="w-4 h-4" /> Ara
            </a>
            <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className={cn(BTN_GHOST, "text-emerald-300")}>
              <MessageCircle className="w-4 h-4" /> WhatsApp
            </a>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <span className={CHIP}>{market}</span>
        <span className={CHIP}>{lead.sourceText}</span>
        <span className={CHIP}>{lead.round}. tur</span>
        <span className={CHIP}>{fmtDate(lead.createdAt)}</span>
      </div>

      {!digits && <PhoneAdder leadId={lead.id} onDone={onChanged} />}

      {lead.customerNote && (
        <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-violet-300">Müşterinin kendi yazdığı</p>
          <p className="text-sm text-slate-200 whitespace-pre-wrap mt-1">{lead.customerNote}</p>
        </div>
      )}

      {lead.calls.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Önceki görüşmeler</p>
          {lead.calls.map((c) => (
            <p key={c.id} className="text-xs text-slate-400">
              {fmtDateTime(c.createdAt)} · <b className="text-slate-200">{OUTCOME_LABEL[c.outcome as Outcome] ?? c.outcome}</b>
              {c.note ? ` — ${c.note}` : ""}
            </p>
          ))}
        </div>
      )}

      {lead.status === "appointment" && lead.appointmentAt && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-200 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CalendarClock className="w-4 h-4" /> 📅 Randevu: {fmtDateTime(lead.appointmentAt)} — vakti geldiğinde sana hatırlatılacak
          </span>
          {!showForm && (
            <button onClick={() => setShowForm(true)} className="text-xs font-bold underline">
              Erken görüştüm — sonuç bildir
            </button>
          )}
        </div>
      )}

      {showForm && <ResultForm lead={lead} onDone={onChanged} />}
    </div>
  );
}

export function MyLeads({ leads, onChanged }: { leads: MyLead[]; onChanged: () => void }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Elimdeki numaralar ({leads.length})</h2>
      {leads.length === 0 ? (
        <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center">
          Elinde numara yok. Aşağıdaki havuzdan bir numara al.
        </p>
      ) : (
        leads.map((l) => <LeadCard key={l.id} lead={l} onChanged={onChanged} />)
      )}
    </section>
  );
}
