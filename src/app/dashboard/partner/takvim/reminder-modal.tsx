"use client";

// Yeni / düzenle hatırlatma penceresi.
import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAX_EVERY_N_DAYS, MAX_MESSAGE, MAX_TITLE, REPEATS, REPEAT_LABEL, istanbulDayKeyOf, istanbulTimeHm, type Repeat } from "@/lib/partner/reminders-core";
import { GHOST_BTN, GRADIENT_BTN, INPUT } from "../_components/ui";
import { errText, requestJson } from "../_components/client";
import type { ReminderDto } from "@/lib/partner/reminders";

/** Pazartesi'den başlayan sıra; değerler 0=Pazar … 6=Cumartesi */
const WEEKDAY_CHOICES: { value: number; label: string }[] = [
  { value: 1, label: "Pzt" },
  { value: 2, label: "Sal" },
  { value: 3, label: "Çar" },
  { value: 4, label: "Per" },
  { value: 5, label: "Cum" },
  { value: 6, label: "Cmt" },
  { value: 0, label: "Paz" },
];

interface FormState {
  title: string;
  message: string;
  repeat: Repeat;
  startDate: string;
  timeHm: string;
  weekdays: number[];
  everyNDays: string;
}

function initialState(existing: ReminderDto | null, defaultDay: string): FormState {
  if (!existing) {
    return { title: "", message: "", repeat: "once", startDate: defaultDay, timeHm: "10:00", weekdays: [], everyNDays: "2" };
  }
  const at = new Date(existing.nextRunAt);
  return {
    title: existing.title,
    message: existing.message ?? "",
    repeat: existing.repeat as Repeat,
    startDate: istanbulDayKeyOf(at),
    timeHm: istanbulTimeHm(at),
    weekdays: existing.repeat === "weekdays" ? existing.weekdays : [],
    everyNDays: String(existing.everyNDays ?? 2),
  };
}

function schedulePayload(f: FormState): Record<string, unknown> {
  return {
    repeat: f.repeat,
    startDate: f.startDate,
    timeHm: f.timeHm,
    ...(f.repeat === "weekdays" ? { weekdays: f.weekdays } : {}),
    ...(f.repeat === "every_n_days" ? { everyNDays: Number(f.everyNDays) } : {}),
  };
}

function scheduleChanged(a: FormState, b: FormState): boolean {
  return JSON.stringify(schedulePayload(a)) !== JSON.stringify(schedulePayload(b));
}

function Hint({ f }: { f: FormState }) {
  const day = Number(f.startDate.slice(8));
  if (f.repeat === "monthly") return <p className="text-xs text-slate-500">Her ayın {day}. günü. Kısa aylarda ayın son günü gelir.</p>;
  if (f.repeat === "yearly") return <p className="text-xs text-slate-500">Her yıl aynı gün ve ay.</p>;
  if (f.repeat === "weekly") return <p className="text-xs text-slate-500">Seçtiğin tarihin haftanın günü her hafta tekrarlanır.</p>;
  return null;
}

export function ReminderModal({ existing, defaultDay, onClose, onSaved }: { existing: ReminderDto | null; defaultDay: string; onClose: () => void; onSaved: () => void }) {
  const [initial] = useState(() => initialState(existing, defaultDay));
  const [f, setF] = useState<FormState>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((prev) => ({ ...prev, [key]: value }));

  const toggleDay = (d: number) => set("weekdays", f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d]);

  async function save() {
    if (!f.title.trim()) return setErr("Başlık yaz");
    if (f.repeat === "weekdays" && f.weekdays.length === 0) return setErr("En az bir gün seç");
    setBusy(true);
    setErr(null);
    try {
      if (existing) {
        await requestJson(`/api/partner/reminders/${existing.id}`, "PATCH", {
          title: f.title.trim(),
          message: f.message.trim() || null,
          ...(scheduleChanged(f, initial) ? schedulePayload(f) : {}),
        });
      } else {
        await requestJson("/api/partner/reminders", "POST", {
          title: f.title.trim(),
          ...(f.message.trim() ? { message: f.message.trim() } : {}),
          ...schedulePayload(f),
        });
      }
      onSaved();
    } catch (e) {
      setErr(errText(e, "Kaydedilemedi"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={existing ? "Hatırlatmayı düzenle" : "Yeni hatırlatma"}>
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-black">{existing ? "Hatırlatmayı düzenle" : "Yeni hatırlatma"}</h2>
          <button onClick={onClose} aria-label="Kapat" className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block text-xs text-slate-400">
          Başlık
          <input value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={MAX_TITLE} placeholder="Ör. Ali'yi ara" className={cn(INPUT, "mt-1")} />
        </label>
        <label className="block text-xs text-slate-400">
          Mesaj (isteğe bağlı)
          <textarea value={f.message} onChange={(e) => set("message", e.target.value)} maxLength={MAX_MESSAGE} rows={2} className={cn(INPUT, "mt-1 resize-none")} />
        </label>

        <label className="block text-xs text-slate-400">
          Tekrar
          <select value={f.repeat} onChange={(e) => set("repeat", e.target.value as Repeat)} className={cn(INPUT, "mt-1")}>
            {REPEATS.map((r) => (
              <option key={r} value={r}>
                {REPEAT_LABEL[r]}
              </option>
            ))}
          </select>
        </label>

        {f.repeat === "weekdays" && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Günler">
            {WEEKDAY_CHOICES.map((d) => (
              <button
                key={d.value}
                type="button"
                onClick={() => toggleDay(d.value)}
                aria-pressed={f.weekdays.includes(d.value)}
                className={cn("px-3 py-1.5 rounded-lg border text-sm font-semibold", f.weekdays.includes(d.value) ? "border-fuchsia-500 bg-fuchsia-500/20" : "border-slate-700 text-slate-400")}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
        {f.repeat === "every_n_days" && (
          <label className="block text-xs text-slate-400">
            Kaç günde bir?
            <input type="number" min={1} max={MAX_EVERY_N_DAYS} value={f.everyNDays} onChange={(e) => set("everyNDays", e.target.value)} className={cn(INPUT, "mt-1")} />
          </label>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-400">
            {f.repeat === "once" ? "Tarih" : "Başlangıç tarihi"}
            <input type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} className={cn(INPUT, "mt-1")} />
          </label>
          <label className="block text-xs text-slate-400">
            Saat (Türkiye)
            <input type="time" value={f.timeHm} onChange={(e) => set("timeHm", e.target.value)} className={cn(INPUT, "mt-1")} />
          </label>
        </div>
        <Hint f={f} />

        {err && <p className="text-sm text-rose-300">{err}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={GHOST_BTN}>
            Vazgeç
          </button>
          <button onClick={() => void save()} disabled={busy} className={GRADIENT_BTN}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Kaydet
          </button>
        </div>
      </div>
    </div>
  );
}
