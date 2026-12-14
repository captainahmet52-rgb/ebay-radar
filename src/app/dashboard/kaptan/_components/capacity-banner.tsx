"use client";

// Bugün → eklenti kapasitesi şeridi: yeşil "güvenli" ya da amber "eksik / Chrome yavaşlatılıyor" + Eklentiler bağlantısı.
import Link from "next/link";
import { AlertTriangle, ShieldAlert, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { capacityBanner } from "@/lib/kaptan/capacity-advice";
import type { TodayCapacity } from "./today-types";

export function CapacityBanner({ capacities, stuckAgents }: { capacities: TodayCapacity[] | null; stuckAgents?: { id: string; name: string }[] }) {
  // Takılan eklenti her şeyden önemli: kırmızı şerit yeşil/amber'in önüne geçer
  if (stuckAgents && stuckAgents.length > 0) {
    const names = stuckAgents.slice(0, 3).map((a) => a.name).join(", ") + (stuckAgents.length > 3 ? ` +${stuckAgents.length - 3}` : "");
    return (
      <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <ShieldAlert className="w-5 h-5 shrink-0 text-rose-300" />
        <p className="text-sm font-bold flex-1 min-w-[220px] text-rose-200">
          {stuckAgents.length} eklenti takıldı: {names} — RDP&apos;den bak
        </p>
        <Link href="/dashboard/kaptan/eklentiler" className="text-xs font-bold text-cyan-300 hover:text-white">
          Eklentiler →
        </Link>
      </div>
    );
  }
  // Kapasite alınamadıysa ya da hiç hedef yoksa şerit çıkmaz (boş uyarı gürültü olur)
  if (!capacities || capacities.length === 0) return null;
  const b = capacityBanner(capacities);
  const ok = b.tone === "ok";
  const Icon = ok ? ShieldCheck : AlertTriangle;
  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1",
        ok ? "border-emerald-500/30 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10"
      )}
    >
      <Icon className={cn("w-5 h-5 shrink-0", ok ? "text-emerald-300" : "text-amber-300")} />
      <p className={cn("text-sm font-bold flex-1 min-w-[220px]", ok ? "text-emerald-200" : "text-amber-200")}>{b.text}</p>
      {!ok && (
        <Link href="/dashboard/kaptan/eklentiler" className="text-xs font-bold text-cyan-300 hover:text-white">
          Eklentiler →
        </Link>
      )}
    </div>
  );
}
