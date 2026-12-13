"use client";

// Görüşme sonucu formu (Kaptan akışıyla aynı uç nokta mantığı). Anlamlı sonuçlarda en az 30 karakter not.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { OUTCOMES, OUTCOME_LABEL, type Outcome } from "@/lib/kaptan/sales-core";
import { PARTNER_NOTE_MIN, noteError, noteRequired } from "@/lib/partner/sales-rules";
import { GRADIENT_BTN, INPUT } from "../_components/ui";
import { errText, requestJson } from "../_components/client";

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

export function ResultForm({ leadId, round, onDone }: { leadId: string; round: number; onDone: () => void }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [appt, setAppt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    if (!outcome) return setErr("Önce sonucu seç");
    if (outcome === "appointment" && !appt) return setErr("Randevu için tarih ve saat seç");
    const problem = noteError(outcome, note);
    if (problem) return setErr(problem);
    setBusy(true);
    setErr(null);
    try {
      await requestJson(`/api/partner/sales/leads/${leadId}`, "POST", {
        action: "outcome",
        outcome,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(outcome === "appointment" ? { appointmentAt: new Date(appt).toISOString() } : {}),
      });
      onDone();
    } catch (e) {
      setErr(errText(e, "Kaydedilemedi"));
    } finally {
      setBusy(false);
    }
  }

  const needNote = outcome ? noteRequired(outcome) : false;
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
      {outcome === "no_answer" && round >= 3 && <p className="text-xs text-amber-300">Bu son tur — açmadı derseniz numara kaybedilmiş sayılır.</p>}
      <div>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="Ne konuştunuz, sıradaki adım ne?"
          className={cn(INPUT, "resize-none")}
        />
        <p className={cn("text-[11px] mt-1", needNote && note.trim().length < PARTNER_NOTE_MIN ? "text-amber-300" : "text-slate-500")}>
          {needNote ? `En az ${PARTNER_NOTE_MIN} karakter · ` : "Açmadı / yanlış numarada not isteğe bağlı · "}
          {note.trim().length}/500
        </p>
      </div>
      {err && <p className="text-sm text-rose-300">{err}</p>}
      <button onClick={() => void submit()} disabled={busy || !outcome} className={GRADIENT_BTN}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Sonucu bildir
      </button>
    </div>
  );
}
