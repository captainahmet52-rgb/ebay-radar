"use client";

// Bugün → kısa "Yapılacaklar" listesi (tam liste Görevler sekmesinde).
import Link from "next/link";
import { Circle } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD } from "./ui";
import type { TodayTask } from "./today-types";

export function MiniTasks({ tasks, total }: { tasks: TodayTask[] | null; total: number }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-black">Yapılacaklar{tasks ? ` (${total})` : ""}</h3>
        <Link href="/dashboard/kaptan/gorevler" className="text-xs font-bold text-cyan-300 hover:text-white">
          Görevlere git →
        </Link>
      </div>
      {!tasks ? (
        <p className="text-sm text-slate-500">Görevler alınamadı.</p>
      ) : tasks.length === 0 ? (
        <p className={cn(CARD, "text-sm text-slate-300")}>Yapılacak iş yok ⚓</p>
      ) : (
        <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40">
          {tasks.map((t) => (
            <Link key={t.id} href="/dashboard/kaptan/gorevler" className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-800/40">
              <Circle className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="text-sm flex-1 min-w-0 truncate">{t.title}</span>
              {t.priority === "urgent" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full text-rose-200 bg-rose-500/15 border border-rose-500/40">Acil</span>}
              {t.daysOpen >= 1 && <span className="text-[11px] text-amber-200">⏰ {t.daysOpen} gün</span>}
            </Link>
          ))}
          {total > tasks.length && <p className="px-4 py-2 text-xs text-slate-500">+ {total - tasks.length} iş daha</p>}
        </div>
      )}
    </section>
  );
}
