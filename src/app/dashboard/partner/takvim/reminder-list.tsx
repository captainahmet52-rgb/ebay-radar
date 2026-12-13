"use client";

// "Tüm hatırlatmalar": Şimdi gönder / Düzenle / Sil / aktif aç-kapa.
import { useState } from "react";
import { BellRing, Pencil, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { describeRepeat } from "@/lib/partner/reminders-core";
import type { ReminderDto } from "@/lib/partner/reminders";
import { CARD, GHOST_BTN } from "../_components/ui";
import { errText, fmtDateTime, requestJson } from "../_components/client";

interface Props {
  reminders: ReminderDto[];
  onEdit: (r: ReminderDto) => void;
  onChanged: () => void;
}

export function ReminderList({ reminders, onEdit, onChanged }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  async function run(id: string, job: () => Promise<unknown>, okText?: string) {
    setBusyId(id);
    setMsg(null);
    try {
      await job();
      if (okText) setMsg({ text: okText, ok: true });
      onChanged();
    } catch (e) {
      setMsg({ text: errText(e), ok: false });
    } finally {
      setBusyId(null);
    }
  }

  const remove = (r: ReminderDto) => {
    if (!window.confirm(`"${r.title}" silinsin mi?`)) return;
    void run(r.id, () => requestJson(`/api/partner/reminders/${r.id}`, "DELETE"));
  };

  return (
    <section className={cn(CARD, "space-y-3")}>
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300 inline-flex items-center gap-2">
        <BellRing className="w-4 h-4 text-fuchsia-400" /> Tüm hatırlatmalar ({reminders.length})
      </h2>
      {msg && <p className={cn("text-sm", msg.ok ? "text-emerald-300" : "text-rose-300")}>{msg.text}</p>}
      {reminders.length === 0 && <p className="text-sm text-slate-500 rounded-lg border border-dashed border-slate-800 px-3 py-4 text-center">Henüz hatırlatma yok.</p>}
      {reminders.map((r) => (
        <div key={r.id} className={cn("rounded-lg border border-slate-800 bg-slate-950/40 p-3 space-y-2", !r.active && "opacity-60")}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold break-words">{r.title}</p>
              {r.message && <p className="text-xs text-slate-400 whitespace-pre-wrap">{r.message}</p>}
              <p className="text-xs text-slate-500 mt-1">
                {describeRepeat(r)} · {r.active ? `Sıradaki: ${fmtDateTime(r.nextRunAt)}` : "Kapalı"}
              </p>
              {r.lastSentAt && <p className="text-[11px] text-slate-600">Son tetiklenme: {fmtDateTime(r.lastSentAt)}</p>}
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-400 shrink-0">
              <input
                type="checkbox"
                className="h-4 w-4 accent-fuchsia-500"
                checked={r.active}
                disabled={busyId === r.id}
                onChange={(e) => void run(r.id, () => requestJson(`/api/partner/reminders/${r.id}`, "PATCH", { active: e.target.checked }))}
              />
              Aktif
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={busyId === r.id} onClick={() => void run(r.id, () => requestJson(`/api/partner/reminders/${r.id}/send-now`, "POST"), "Telegram'a gönderildi")} className={GHOST_BTN}>
              <Send className="w-3.5 h-3.5" /> Şimdi gönder
            </button>
            <button disabled={busyId === r.id} onClick={() => onEdit(r)} className={GHOST_BTN}>
              <Pencil className="w-3.5 h-3.5" /> Düzenle
            </button>
            <button disabled={busyId === r.id} onClick={() => remove(r)} className={cn(GHOST_BTN, "text-rose-300")}>
              <Trash2 className="w-3.5 h-3.5" /> Sil
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
