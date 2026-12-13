"use client";

// Partner → Takvim: ay görünümü (hatırlatma + randevu), gün detayı, hatırlatma yönetimi.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { istanbulDayIndex, dayIndexToKey, istanbulDayKeyOf, istanbulTimeHm, occursOnDay } from "@/lib/partner/reminders-core";
import type { ReminderDto } from "@/lib/partner/reminders";
import type { MyLead } from "@/lib/kaptan/sales";
import { CARD, GHOST_BTN, GRADIENT_BTN } from "../_components/ui";
import { errText, requestJson } from "../_components/client";
import { CalendarGrid, monthCells, type DayMarks } from "./calendar-grid";
import { ReminderList } from "./reminder-list";
import { ReminderModal } from "./reminder-modal";

interface Appointment {
  id: string;
  name: string;
  at: Date;
}

function todayKey(): string {
  return dayIndexToKey(istanbulDayIndex(new Date()));
}

function computeMarks(month: string, reminders: ReminderDto[], appts: Appointment[]): Map<string, DayMarks> {
  const marks = new Map<string, DayMarks>();
  const active = reminders.filter((r) => r.active).map((r) => ({ ...r, nextRunAt: new Date(r.nextRunAt) }));
  for (const day of monthCells(month)) {
    const reminderCount = active.filter((r) => occursOnDay(r, day)).length;
    const apptCount = appts.filter((a) => istanbulDayKeyOf(a.at) === day).length;
    if (reminderCount || apptCount) marks.set(day, { reminders: reminderCount, appointments: apptCount });
  }
  return marks;
}

function DayDetail({ day, reminders, appts }: { day: string; reminders: ReminderDto[]; appts: Appointment[] }) {
  const items = [
    ...reminders
      .filter((r) => r.active && occursOnDay({ ...r, nextRunAt: new Date(r.nextRunAt) }, day))
      .map((r) => ({ key: `r-${r.id}`, time: r.timeHm, label: r.title, kind: "Hatırlatma" })),
    ...appts.filter((a) => istanbulDayKeyOf(a.at) === day).map((a) => ({ key: `a-${a.id}`, time: istanbulTimeHm(a.at), label: `${a.name} ile randevu`, kind: "Randevu" })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  return (
    <div className={cn(CARD, "space-y-2")}>
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">{day}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">Bu gün için kayıt yok.</p>
      ) : (
        items.map((i) => (
          <p key={i.key} className="text-sm flex items-center gap-2">
            <b className="font-mono text-fuchsia-300">{i.time}</b>
            <span className="break-words">{i.label}</span>
            <span className="text-[11px] text-slate-500 ml-auto shrink-0">{i.kind}</span>
          </p>
        ))
      )}
    </div>
  );
}

export default function PartnerCalendarPage() {
  const [reminders, setReminders] = useState<ReminderDto[] | null>(null);
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [today] = useState(todayKey);
  const [month, setMonth] = useState(() => `${todayKey().slice(0, 7)}-01`);
  const [selected, setSelected] = useState(todayKey);
  const [modal, setModal] = useState<{ existing: ReminderDto | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const [rem, sales] = await Promise.all([
        requestJson<{ reminders: ReminderDto[] }>("/api/partner/reminders"),
        requestJson<{ mine: MyLead[] }>("/api/partner/sales"),
      ]);
      setReminders(rem.reminders);
      setAppts(
        sales.mine
          .filter((l) => l.status === "appointment" && l.appointmentAt)
          .map((l) => ({ id: l.id, name: l.name || "İsimsiz", at: new Date(l.appointmentAt as string) }))
      );
      setErr(null);
    } catch (e) {
      setErr(errText(e, "Takvim yüklenemedi"));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const marks = useMemo(() => computeMarks(month, reminders ?? [], appts), [month, reminders, appts]);

  if (!reminders && !err) {
    return (
      <p className="text-sm text-slate-400 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
      </p>
    );
  }
  if (!reminders) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-300">{err}</p>
        <button onClick={() => void load()} className={GHOST_BTN}>
          <RefreshCw className="w-4 h-4" /> Tekrar dene
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-400">Hatırlatmalar Telegram&apos;a gelir. Saatler Türkiye saatidir.</p>
        <button onClick={() => setModal({ existing: null })} className={GRADIENT_BTN}>
          <Plus className="w-4 h-4" /> Yeni hatırlatma
        </button>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
        <div className={CARD}>
          <CalendarGrid monthKey={month} todayKey={today} selected={selected} marks={marks} onSelect={setSelected} onMonth={setMonth} />
        </div>
        <DayDetail day={selected} reminders={reminders} appts={appts} />
      </div>
      <ReminderList reminders={reminders} onEdit={(r) => setModal({ existing: r })} onChanged={() => void load()} />
      {modal && (
        <ReminderModal
          existing={modal.existing}
          defaultDay={selected >= today ? selected : today}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
