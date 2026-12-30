"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import type { DashboardHome } from "@/lib/dashboard-home";
import type { OnboardingStatus } from "@/components/dashboard/onboarding-card";
import type { FulfillmentStatus } from "@/types";

export type { DashboardHome };

export interface Stats {
  waitingProfit: number;
  totalProfit: number;
  totalOrders: number;
  activeListings: number;
  pendingOrders: number;
  successRate: number;
  thisMonthProfit: number;
  thisMonthChange: number | null;
  avgProfitPerOrder: number;
  dailyProfit: { date: string; profit: number }[];
  recentOrders: { id: string; asin: string; salePrice: number; netProfit: number; status: FulfillmentStatus; date: string }[];
  onboarding: OnboardingStatus;
}

// Kâr ancak sipariş kargolanınca sayılır; bu satır bekleyenleri gösterir.
export const waitingLine = (s: Stats): string | null => s.waitingProfit > 0 ? `Bekleyen siparişlerden ${money(s.waitingProfit)} daha gelecek.` : null;

export interface EvProps {
  stats: Stats;
  home: DashboardHome;
  greeting: string;
}

const fetcher = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};

export function useHomeData() {
  const stats = useSWR<Stats>("/api/orders/stats", fetcher);
  const home = useSWR<DashboardHome>("/api/dashboard/home", fetcher);
  return {
    stats: stats.data,
    home: home.data,
    failed: Boolean((stats.error && !stats.data) || (home.error && !home.data)),
    retry: () => { stats.mutate(); home.mutate(); },
  };
}

/** Saat tarayıcıda okunur; sunucu çıktısıyla uyuşmazlık olmaz. */
export function useGreeting(): string {
  const [greeting, setGreeting] = useState("Merhaba");
  useEffect(() => {
    const h = new Date().getHours();
    setGreeting(h < 12 ? "Günaydın" : h < 18 ? "İyi günler" : "İyi akşamlar");
  }, []);
  return greeting;
}

const SYMBOL: Record<string, string> = { USD: "$", GBP: "£", EUR: "€", CAD: "C$", AUD: "A$" };

export function money(n: number, currency = "USD"): string {
  return `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00A0${SYMBOL[currency] ?? currency}`;
}

/** İlk virgüle kadar, en çok 5 kelime; tam ad çağıran yerde title'da durur. */
export function shortName(title: string): string {
  return title.split(",")[0].trim().split(/\s+/).slice(0, 5).join(" ");
}

export const profit30 = (s: Stats) => Math.round(s.dailyProfit.reduce((n, d) => n + d.profit, 0) * 100) / 100;

export function monthLine(s: Stats): string | null {
  if (!s.thisMonthProfit && s.thisMonthChange == null) return null;
  const base = `Bu ay ${money(s.thisMonthProfit)}`;
  if (s.thisMonthChange == null) return `${base}.`;
  const pct = Math.abs(s.thisMonthChange).toLocaleString("tr-TR");
  return `${base}, geçen aya göre %${pct} ${s.thisMonthChange >= 0 ? "fazla" : "az"}.`;
}

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sayarak yükselen rakam; ekran okuyucu yalnız son değeri duyar. */
export function Say({ value, format = money }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reducedMotion()) { setShown(value); return; }
    let id = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(Math.max((now - t0) / 900, 0), 1);
      setShown(value * (1 - (1 - p) ** 4));
      if (p < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
