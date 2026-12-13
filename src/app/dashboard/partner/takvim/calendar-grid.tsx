"use client";

// Ay takvimi (İstanbul, Pazartesi başlangıçlı). Hatırlatma/randevu olan günlerde nokta.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { dayIndexToKey, dayKeyToIndex } from "@/lib/partner/reminders-core";

const WEEKDAY_HEAD = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const GRID_CELLS = 42;

export interface DayMarks {
  reminders: number;
  appointments: number;
}

/** Ayın ilk günü ("YYYY-MM-01") ± n ay. */
export function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 10);
}

/** Izgara hücreleri: ayı kapsayan 6 hafta, Pazartesi'den başlar. */
export function monthCells(monthKey: string): string[] {
  const first = dayKeyToIndex(monthKey) ?? 0;
  const dow = (new Date(first * 86_400_000).getUTCDay() + 6) % 7; // 0 = Pazartesi
  return Array.from({ length: GRID_CELLS }, (_, i) => dayIndexToKey(first - dow + i));
}

interface Props {
  monthKey: string;
  todayKey: string;
  selected: string;
  marks: Map<string, DayMarks>;
  onSelect: (day: string) => void;
  onMonth: (monthKey: string) => void;
}

export function CalendarGrid({ monthKey, todayKey, selected, marks, onSelect, onMonth }: Props) {
  const [year, month] = monthKey.split("-").map(Number);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <button onClick={() => onMonth(shiftMonth(monthKey, -1))} aria-label="Önceki ay" className="p-2 rounded-lg border border-slate-700 hover:border-slate-500">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <p className="font-black">
          {MONTHS[month - 1]} {year}
        </p>
        <button onClick={() => onMonth(shiftMonth(monthKey, 1))} aria-label="Sonraki ay" className="p-2 rounded-lg border border-slate-700 hover:border-slate-500">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500">
        {WEEKDAY_HEAD.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {monthCells(monthKey).map((day) => {
          const inMonth = day.slice(0, 7) === monthKey.slice(0, 7);
          const mark = marks.get(day);
          return (
            <button
              key={day}
              onClick={() => onSelect(day)}
              aria-label={day}
              aria-pressed={selected === day}
              className={cn(
                "aspect-square rounded-lg border text-sm font-semibold flex flex-col items-center justify-center gap-0.5 transition",
                inMonth ? "text-slate-200" : "text-slate-600",
                selected === day ? "border-fuchsia-500 bg-fuchsia-500/15" : "border-slate-800 hover:border-slate-600",
                day === todayKey && "ring-1 ring-violet-400"
              )}
            >
              <span>{Number(day.slice(8))}</span>
              <span className="flex gap-0.5 h-1.5">
                {mark?.reminders ? <i className="w-1.5 h-1.5 rounded-full bg-fuchsia-400" /> : null}
                {mark?.appointments ? <i className="w-1.5 h-1.5 rounded-full bg-sky-400" /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500 flex gap-4">
        <span className="inline-flex items-center gap-1.5">
          <i className="w-2 h-2 rounded-full bg-fuchsia-400" /> Hatırlatma
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="w-2 h-2 rounded-full bg-sky-400" /> Randevu
        </span>
      </p>
    </div>
  );
}
