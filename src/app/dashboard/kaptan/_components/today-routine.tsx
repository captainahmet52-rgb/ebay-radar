"use client";

// Bugün → "Bugünkü rutinin": Eklentiler, Satış aramaları, Akşam WhatsApp kartları.
import Link from "next/link";
import { MessageCircle, PhoneCall, Puzzle } from "lucide-react";
import { cn } from "@/lib/utils";
import { istanbulHour, whatsappPhase } from "@/lib/kaptan/day";
import { CARD } from "./ui";
import type { TodayCapacity, TodaySales } from "./today-types";

const ROLE_LABEL: Record<string, string> = { stock: "Stok kontrol", product: "Ürün verisi", asin: "ASIN toplayıcı" };

function Ring({ pct, ok }: { pct: number; ok: boolean }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, pct)) * c;
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" className="shrink-0" aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" className="stroke-slate-800" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${filled} ${c}`}
        transform="rotate(-90 32 32)"
        className={ok ? "stroke-emerald-400" : "stroke-amber-400"}
      />
    </svg>
  );
}

function AgentsCard({ capacities }: { capacities: TodayCapacity[] | null }) {
  const byRole = new Map<string, { active: number; target: number }>();
  for (const c of capacities ?? []) {
    const cur = byRole.get(c.role) ?? { active: 0, target: 0 };
    byRole.set(c.role, { active: cur.active + c.active, target: cur.target + c.target });
  }
  const allOk = (capacities ?? []).every((c) => c.enough);
  const sumActive = [...byRole.values()].reduce((s, v) => s + v.active, 0);
  const sumTarget = [...byRole.values()].reduce((s, v) => s + v.target, 0);

  return (
    <div className={cn(CARD, "space-y-3")}>
      <p className="text-sm font-bold inline-flex items-center gap-2">
        <Puzzle className="w-4 h-4 text-cyan-300" /> Eklentiler
      </p>
      {!capacities ? (
        <p className="text-xs text-slate-500">Kapasite bilgisi alınamadı.</p>
      ) : capacities.length === 0 ? (
        <p className="text-xs text-slate-500">Henüz eklenti hedefi tanımlı değil.</p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <Ring pct={sumTarget > 0 ? sumActive / sumTarget : 1} ok={allOk} />
            <p className={cn("text-sm font-bold", allOk ? "text-emerald-300" : "text-amber-200")}>{allOk ? "Hepsi tamam" : "Eksik var"}</p>
          </div>
          <div className="space-y-1.5">
            {[...byRole.entries()].map(([role, v]) => (
              <div key={role}>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>{ROLE_LABEL[role] ?? role}</span>
                  <span className="font-mono">
                    {v.active} / {v.target}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={cn("h-full rounded-full", v.active >= v.target ? "bg-emerald-400" : "bg-amber-400")}
                    style={{ width: `${v.target > 0 ? Math.min(100, (v.active / v.target) * 100) : 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function SalesCard({ sales }: { sales: TodaySales | null }) {
  return (
    <div className={cn(CARD, "space-y-3")}>
      <p className="text-sm font-bold inline-flex items-center gap-2">
        <PhoneCall className="w-4 h-4 text-violet-300" /> Satış aramaları
      </p>
      {!sales ? (
        <p className="text-xs text-slate-500">Satış bilgisi alınamadı.</p>
      ) : (
        <>
          <p className="text-2xl font-black">
            {sales.todayCalls}
            <span className="text-base text-slate-500"> / {sales.dailyCallTarget}</span>
            <span className="text-xs font-semibold text-slate-400"> arama</span>
          </p>
          {sales.poolNew > 0 && <p className="text-xs text-amber-200">Havuzda {sales.poolNew} yeni numara var — önce onları ara</p>}
          <p className="text-xs text-slate-400">
            Bu hafta satış: <b className="text-slate-200">{sales.weekSales}</b> / {sales.weekSalesTarget}
          </p>
          <Link href="/dashboard/kaptan/satis" className="inline-block text-xs font-bold text-cyan-300 hover:text-white">
            Havuza git →
          </Link>
        </>
      )}
    </div>
  );
}

function WhatsappCard() {
  const phase = whatsappPhase(istanbulHour(new Date()));
  const chip = phase === "before" ? "17:00'de başlıyor" : phase === "now" ? "Şimdi" : "Bugün bitti";
  return (
    <div className={cn(CARD, "space-y-3")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold inline-flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-emerald-300" /> Akşam WhatsApp
        </p>
        <span
          className={cn(
            "text-[11px] font-bold px-2 py-0.5 rounded-full border",
            phase === "now" ? "text-emerald-200 bg-emerald-500/15 border-emerald-500/40" : "text-slate-300 bg-slate-800 border-slate-700"
          )}
        >
          {chip}
        </span>
      </div>
      <p className="text-xs text-slate-400 leading-relaxed">
        Akşam 17:00&apos;den sonra bir kez, 1 saat: canlı destek ve WhatsApp&apos;taki bekleyen bütün soruları cevapla. Satışa döneni bize bildir.
      </p>
    </div>
  );
}

export function TodayRoutine({ capacities, sales }: { capacities: TodayCapacity[] | null; sales: TodaySales | null }) {
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-black">Bugünkü rutinin</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <AgentsCard capacities={capacities} />
        <SalesCard sales={sales} />
        <WhatsappCard />
      </div>
    </section>
  );
}
