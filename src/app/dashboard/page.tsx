"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import useSWR from "swr";
import dynamic from "next/dynamic";
import Link from "next/link";
import { DollarSign, List, TrendingUp, Clock, Plus, Zap } from "lucide-react";
import { StatsCard } from "@/components/dashboard/stats-card";
import { RecentOrders } from "@/components/dashboard/recent-orders";

// Grafik kütüphanesi (recharts) bundle'ın en ağır parçası — sayfa açılışını
// bloklamasın diye tembel yüklenir; yüklenene dek aynı boyutta iskelet gösterilir.
const ProfitChart = dynamic(
  () => import("@/components/dashboard/profit-chart").then((m) => m.ProfitChart),
  {
    ssr: false,
    loading: () => (
      <div className="ln-card h-[260px] sm:h-[340px] animate-pulse" aria-hidden="true" />
    ),
  }
);
import { OnboardingCard } from "@/components/dashboard/onboarding-card";
import { TelegramPromptCard } from "@/components/dashboard/telegram-prompt-card";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

/** Saate göre karşılama; sunucu çıktısıyla uyuşmazlık olmasın diye yalnız tarayıcıda hesaplanır. */
function useGreeting(): string {
  const [greeting, setGreeting] = useState("Merhaba");
  useEffect(() => {
    const h = new Date().getHours();
    setGreeting(h < 12 ? "Günaydın" : h < 18 ? "İyi günler" : "İyi akşamlar");
  }, []);
  return greeting;
}

export default function DashboardPage() {
  const { data: stats } = useSWR("/api/orders/stats", fetcher);
  const greeting = useGreeting();
  const pending: number = stats?.pendingOrders ?? 0;

  return (
    <div className="space-y-4">
      {/* Karşılama + hızlı eylemler */}
      <div className="ln-hello">
        <Image src="/brand/ahtapot-kutluyor.webp" alt="" width={84} height={84} priority />
        <div>
          <h1>{greeting}, mağazanın güncel durumu</h1>
          <p>
            {pending > 0 ? (
              <>
                {pending} siparişin işlem bekliyor. <Link href="/dashboard/orders">Siparişlere bak</Link>.
              </>
            ) : (
              "Bekleyen siparişin yok."
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link href="/dashboard/products" className="ln-btn ln-btn-fill ln-btn-sm">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Ürün Ekle
        </Link>
        <Link href="/dashboard/stores" className="ln-btn ln-btn-line ln-btn-sm">
          <Zap className="h-4 w-4" aria-hidden="true" />
          eBay Bağla
        </Link>
      </div>

      {/* Başlarken rehberi: hesap boşken görünür, adımlar bitince kaybolur */}
      <OnboardingCard status={stats?.onboarding} />

      {/* Telegram daveti: mağaza bağlı + Telegram bağlı değil + bot kurulu iken */}
      <TelegramPromptCard hasEbayAccount={Boolean(stats?.onboarding?.hasEbayAccount)} />

      {/* KPI kutuları */}
      <div className="ln-grid ln-g4">
        <StatsCard title="Toplam Kâr" value={stats?.totalProfit ?? 0} prefix="$" icon={<DollarSign />} color="violet" delay={0} />
        <StatsCard title="Aktif Listeler" value={stats?.activeListings ?? 0} icon={<List />} color="blue" delay={0.05} />
        <StatsCard
          title="Bu Ay Kâr"
          value={stats?.thisMonthProfit ?? 0}
          prefix="$"
          change={stats?.thisMonthChange ?? undefined}
          icon={<TrendingUp />}
          color="green"
          delay={0.1}
        />
        <StatsCard title="Bekleyen Sipariş" value={pending} icon={<Clock />} color="amber" delay={0.15} />
      </div>

      {/* Grafik + son siparişler */}
      <div className="ln-grid ln-g-main">
        <ProfitChart data={stats?.dailyProfit} />
        <RecentOrders orders={stats?.recentOrders} />
      </div>

      {/* Özet */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Başarı Oranı", value: `%${stats?.successRate ?? 0}` },
          { label: "Ort. Kâr/Sipariş", value: `$${(stats?.avgProfitPerOrder ?? 0).toFixed(2)}` },
          { label: "Toplam Sipariş", value: `${stats?.totalOrders ?? 0}` },
        ].map((item) => (
          <div key={item.label} className="ln-card flex items-center justify-between gap-3" style={{ padding: "14px 18px", boxShadow: "none" }}>
            <span className="ln-hint">{item.label}</span>
            <b className="text-base">{item.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
