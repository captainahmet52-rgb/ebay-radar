"use client";

import { useEffect, useState } from "react";
import type { PlanAccount } from "../auto-upload/types";
import { daysLeftInMonth, monthlyLimitUsage } from "@/lib/auto-upload-view";
import { Bar, Inner, Panel, Tag } from "./ui";
import { C } from "../auto-upload/styles";

export function LimitCard({ account }: { account: PlanAccount | null }) {
  const [quota, setQuota] = useState<{ used: number; productLimit: number } | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/depot?page=1&limit=1").then((r) => r.ok ? r.json() : Promise.reject())
      .then((v) => { if (live) setQuota(v.meta); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!account) return null;
  const usage = monthlyLimitUsage(account.sellingLimitQty, account.activeListings);
  const days = daysLeftInMonth(new Date());
  const money = account.sellingLimitAmount == null ? null : new Intl.NumberFormat("tr-TR", {
    style: "currency", currency: account.sellingLimitCurrency || "USD", maximumFractionDigits: 0,
  }).format(account.sellingLimitAmount);
  return <Panel title="eBay satış limitin" right={`şu an ${account.activeListings} ilanın yayında`}>
    {usage ? <Inner>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", color: C.text, fontSize: 13 }}>
        <span>Yayındaki ilan / adet limiti</span><span>{usage.used} / {usage.limit}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}><Bar pct={usage.pct} warn={usage.nearLimit} label="eBay adet limiti" />{usage.nearLimit && <Tag>Limite yaklaşıyor</Tag>}</div>
      {money && <p style={{ margin: "12px 0 0", color: C.muted, fontSize: 13 }}>Tutar limiti: {money}</p>}
    </Inner> : <p style={{ color: C.muted, fontSize: 13 }}>eBay limitin henüz okunmadı — okununca burada görünür.</p>}
    <Inner style={{ marginTop: 12 }}>
      <strong style={{ color: C.text, fontSize: 13 }}>Limitini büyütmek için</strong>
      <p style={{ color: C.muted, fontSize: 13, lineHeight: 1.6, margin: "6px 0" }}>eBay satış limitini takvim ayı üzerinden verir ve her ayın 1&apos;inde yeniler. Limitini düzenli kullanan mağazaların limiti zamanla büyüyebilir.</p>
      <p style={{ color: C.muted, fontSize: 13, margin: 0 }}>Ayın bitmesine {days} gün var{account.recommendedDailyUpload ? `; günde ${account.recommendedDailyUpload} ürün öneriyoruz` : ""}.</p>
    </Inner>
    {quota && <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, color: C.muted, fontSize: 12 }}><span>Paket ürün kullanımı: {quota.used} / {quota.productLimit}</span><Bar pct={quota.productLimit ? quota.used / quota.productLimit * 100 : 0} label="Paket ürün kullanımı" /></div>}
  </Panel>;
}
