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
  const usage = monthlyLimitUsage(account.sellingLimitQty, account.limitUsed.qty);
  const amount = monthlyLimitUsage(account.sellingLimitAmount, account.limitUsed.amount);
  const days = daysLeftInMonth(new Date());
  const money = (n: number) => new Intl.NumberFormat("tr-TR", {
    style: "currency", currency: account.sellingLimitCurrency || "USD", maximumFractionDigits: 0,
  }).format(n);
  const bars = [
    ...(usage ? [{ ...usage, title: "Adet", text: `${usage.used.toLocaleString("tr-TR")} / ${usage.limit.toLocaleString("tr-TR")}`, label: "eBay adet limiti" }] : []),
    ...(amount ? [{ ...amount, title: "Tutar", text: `${money(amount.used)} / ${money(amount.limit)}`, label: "eBay tutar limiti" }] : []),
  ];
  return <Panel title="eBay satış limitin" right={`şu an ${account.activeListings} ilanın yayında`}>
    {bars.length ? <Inner>
      {bars.map((b) => <div key={b.title} style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", color: C.text, fontSize: 13 }}>
          <span>{b.title}</span><span>{b.text}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}><Bar pct={b.pct} warn={b.nearLimit} label={b.label} />{b.nearLimit && <Tag>Limite yaklaşıyor</Tag>}</div>
      </div>)}
      <p style={{ margin: 0, color: C.muted, fontSize: 13 }}>eBay ilanı değil adedi sayar: 2 stoklu ilan 2 adettir.</p>
    </Inner> : <p style={{ color: C.muted, fontSize: 13 }}>eBay limitin henüz okunmadı — okununca burada görünür.</p>}
    <Inner style={{ marginTop: 12 }}>
      <strong style={{ color: C.text, fontSize: 13 }}>Limitini büyütmek için</strong>
      <p style={{ color: C.muted, fontSize: 13, lineHeight: 1.6, margin: "6px 0" }}>eBay satış limitini takvim ayı üzerinden verir ve her ayın 1&apos;inde yeniler. Limitini düzenli kullanan mağazaların limiti zamanla büyüyebilir.</p>
      <p style={{ color: C.muted, fontSize: 13, margin: 0 }}>Ayın bitmesine {days} gün var{account.recommendedDailyUpload ? `; günde ${account.recommendedDailyUpload} ürün öneriyoruz` : ""}.</p>
    </Inner>
    {quota && <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, color: C.muted, fontSize: 12 }}><span>Paket ürün kullanımı: {quota.used} / {quota.productLimit}</span><Bar pct={quota.productLimit ? quota.used / quota.productLimit * 100 : 0} label="Paket ürün kullanımı" /></div>}
  </Panel>;
}
