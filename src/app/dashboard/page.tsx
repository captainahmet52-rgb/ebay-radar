"use client";

import { useSkin } from "@/components/layout/theme";
import { EvDeniz } from "@/components/dashboard/home/ev-deniz";
import { EvRenkli } from "@/components/dashboard/home/ev-renkli";
import { EvVitrin } from "@/components/dashboard/home/ev-vitrin";
import { Durum, YeniMusteri } from "@/components/dashboard/home/parcalar";
import { useGreeting, useHomeData } from "@/components/dashboard/home/veri";

const EV = { deniz: EvDeniz, renkli: EvRenkli, vitrin: EvVitrin };

export default function DashboardPage() {
  const skin = useSkin();
  const greeting = useGreeting();
  const { stats, home, failed, retry } = useHomeData();

  if (failed) return <Durum tur="hata" onRetry={retry} />;
  if (!stats || !home) return <Durum tur="yukleniyor" />;
  const o = stats.onboarding;
  if (!o.hasEbayAccount && !o.hasProducts && !o.hasOrders) return <YeniMusteri stats={stats} greeting={greeting} />;

  const Ev = EV[skin];
  return <Ev stats={stats} home={home} greeting={greeting} />;
}
