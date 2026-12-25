"use client";

// Kaptan Paneli başlığı + yatay kayan sekme çubuğu. Rozetler /api/kaptan/status'tan (60 sn'de bir
// ve "kaptan:refresh" olayında) yenilenir.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Anchor, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { KAPTAN_REFRESH_EVENT } from "./ui";

interface Badges {
  attention: number;
  tasksOpen: number;
  tasksUrgent: number;
}

const BASE = "/dashboard/kaptan";
const TABS: { href: string; label: string; badge?: "tasks" }[] = [
  { href: BASE, label: "Bugün" },
  { href: `${BASE}/gorevler`, label: "Görevler", badge: "tasks" },
  { href: `${BASE}/eklentiler`, label: "Eklentiler" },
  { href: `${BASE}/etsy-kelime`, label: "Etsy kelime" },
  { href: `${BASE}/etsy-indirim`, label: "Etsy indirim takip" },
  { href: `${BASE}/sunucular`, label: "Sunucular" },
  { href: `${BASE}/harcamalar`, label: "Harcamalar" },
  { href: `${BASE}/satis`, label: "Satış" },
  { href: `${BASE}/yardimci`, label: "AI Yardımcı" },
  { href: `${BASE}/ayarlar`, label: "Ayarlar" },
];
const ORDERS_HREF = `${BASE}/siparisler`;
const REFRESH_MS = 60_000;

export function KaptanNav() {
  const pathname = usePathname() ?? "";
  const [badges, setBadges] = useState<Badges | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/status", { cache: "no-store" });
      if (!r.ok) return;
      const j = await r.json();
      setBadges({ attention: j.counts?.attention ?? 0, tasksOpen: j.tasks?.open ?? 0, tasksUrgent: j.tasks?.urgent ?? 0 });
    } catch {
      // rozet gelmezse sekmeler yine çalışır
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    window.addEventListener(KAPTAN_REFRESH_EVENT, load);
    return () => {
      clearInterval(t);
      window.removeEventListener(KAPTAN_REFRESH_EVENT, load);
    };
  }, [load]);

  const isActive = (href: string) => (href === BASE ? pathname === BASE : pathname === href || pathname.startsWith(`${href}/`));
  const ordersActive = isActive(ORDERS_HREF);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500 to-violet-600 grid place-items-center shadow-lg shadow-cyan-500/20 shrink-0">
          <Anchor className="w-6 h-6 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl sm:text-2xl font-black">Kaptan Paneli</h1>
          <p className="text-sm text-slate-400 truncate">Eklentiler · Satış · WhatsApp</p>
        </div>
        <Link href="/dashboard" aria-label="Panelime dön" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white shrink-0 p-2 -m-2">
          <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">Panelime dön</span>
        </Link>
      </div>

      <nav aria-label="Kaptan sekmeleri" className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-800 [scrollbar-width:thin] -mx-4 px-4 sm:mx-0 sm:px-0">
        <Link
          href={ORDERS_HREF}
          aria-current={ordersActive ? "page" : undefined}
          className={cn(
            "shrink-0 whitespace-nowrap inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-full border transition",
            ordersActive
              ? "bg-rose-600 border-rose-400 text-white shadow-lg shadow-rose-600/30"
              : "bg-rose-500/15 border-rose-500/40 text-rose-200 hover:bg-rose-500/25"
          )}
        >
          Amazon eBay Siparişleri
          {(badges?.attention ?? 0) > 0 && (
            <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full bg-white text-rose-600">{badges?.attention}</span>
          )}
        </Link>
        {TABS.map((t) => {
          const active = isActive(t.href);
          const count = t.badge === "tasks" ? badges?.tasksOpen ?? 0 : 0;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "shrink-0 whitespace-nowrap inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-full border transition",
                active
                  ? "bg-gradient-to-r from-cyan-600/30 to-violet-600/30 border-cyan-400/50 text-white"
                  : "border-transparent text-slate-400 hover:text-white hover:bg-slate-800/60"
              )}
            >
              {t.label}
              {count > 0 && (
                <span
                  className={cn(
                    "text-[11px] font-bold px-1.5 py-0.5 rounded-full",
                    (badges?.tasksUrgent ?? 0) > 0 ? "bg-rose-500/25 text-rose-200" : "bg-amber-500/20 text-amber-200"
                  )}
                >
                  {count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
