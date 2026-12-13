"use client";

// Partner Paneli başlığı + yatay kayan sekme çubuğu.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Handshake } from "lucide-react";
import { cn } from "@/lib/utils";

const BASE = "/dashboard/partner";
const TABS: { href: string; label: string }[] = [
  { href: BASE, label: "Özet" },
  { href: `${BASE}/musteriler`, label: "Müşterilerim" },
  { href: `${BASE}/komisyonlar`, label: "Komisyonlar" },
  { href: `${BASE}/satis`, label: "Satış" },
  { href: `${BASE}/takvim`, label: "Takvim" },
  { href: `${BASE}/notlar`, label: "Not Defteri" },
  { href: `${BASE}/bildirimler`, label: "Bildirimler" },
];

export function PartnerNav({ ratePct }: { ratePct: number }) {
  const pathname = usePathname() ?? "";
  const isActive = (href: string) =>
    href === BASE ? pathname === BASE : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-fuchsia-500 to-violet-600 grid place-items-center shadow-lg shadow-fuchsia-500/20 shrink-0">
          <Handshake className="w-6 h-6 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black">Partner Paneli</h1>
          <p className="text-sm text-slate-400">Getirdiğin her müşterinin her ödemesinden %{ratePct} komisyon</p>
        </div>
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white shrink-0">
          <ArrowLeft className="w-3.5 h-3.5" /> Panelime dön
        </Link>
      </div>

      <nav aria-label="Partner sekmeleri" className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-800 [scrollbar-width:thin]">
        {TABS.map((t) => {
          const active = isActive(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "shrink-0 text-sm font-semibold px-4 py-2 rounded-full border transition",
                active
                  ? "border-fuchsia-500/60 bg-fuchsia-500/15 text-white"
                  : "border-slate-800 text-slate-400 hover:text-white hover:border-slate-600"
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
