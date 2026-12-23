"use client";

import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { C } from "../auto-upload/styles";
import { Bar, Label, Panel, Tag } from "./ui";

interface Summary {
  market: string; readyCount: number; avgPrice: number | null; minPrice: number | null; todayCount: number;
  priceBands: { label: string; count: number }[];
  demand: { sold100: number; sold500: number; sold1000: number };
  computedAt: string;
}

const money = (n: number | null, market: string) => n === null ? "—" : `${({ US: "$", UK: "£", DE: "€", AU: "A$" } as Record<string, string>)[market] ?? "$"}${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
const count = (n: number) => n.toLocaleString("tr-TR");

export function DepotSummary({ market }: { market: string }) {
  const { data, error, isLoading } = useSWR<{ data: Summary }>(`/api/depot/stats?market=${market}`, fetcher, { revalidateOnFocus: false });
  const s = data?.data;
  return <Panel title="Depoda ne var" right={s && s.todayCount > 0 ? `bugün +${count(s.todayCount)}` : undefined}>
    {isLoading && <p style={{ color: C.muted, fontSize: 13 }}>Yükleniyor…</p>}
    {error && <p role="alert" style={{ color: C.warning, fontSize: 13 }}>Depo özeti alınamadı: {error.message}</p>}
    {s && <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginBottom: 20 }}>
        {[ ["HAZIR ÜRÜN", count(s.readyCount)], ["ORTALAMA FİYAT", money(s.avgPrice, market)], ["EN UCUZ", money(s.minPrice, market)] ].map(([label, value]) =>
          <div key={label}><Label>{label}</Label><div style={{ color: C.text, fontSize: 20, fontWeight: 700 }}>{value}</div></div>)}
      </div>
      <Label>FİYAT DAĞILIMI</Label>
      <div style={{ display: "grid", gap: 9, marginBottom: 20 }}>
        {s.priceBands.map((b) => <div key={b.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}>
          <span style={{ width: 80, flexShrink: 0, color: C.muted }}>{b.label.replace(/\d+/g, (n) => money(Number(n), market))}</span>
          <Bar label={b.label} pct={b.count / Math.max(1, ...s.priceBands.map(x => x.count)) * 100} /><span style={{ width: 48, textAlign: "right", color: C.text }}>{count(b.count)}</span>
        </div>)}
      </div>
      <Label>SATIŞ PERFORMANSI</Label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        <Tag tone="good">{count(s.demand.sold1000)} ürün · 1.000+ satan</Tag><Tag tone="good">{count(s.demand.sold500)} ürün · 500+</Tag><Tag tone="good">{count(s.demand.sold100)} ürün · 100+</Tag>
      </div>
      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16 }}><Label>BU ÜRÜNLER NASIL SEÇİLİYOR</Label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {["Amazon'da stokta", "Rakiplerde satışı kanıtlı", "Kâr × talep sırası", "Marka riski taranır", "Aynı ürün herkese gitmez"].map(x => <Tag key={x}>✓ {x}</Tag>)}
        </div>
        <p style={{ fontSize: 11, color: C.muted, margin: "8px 0 0" }}>Prime ve pil/tehlikeli madde için otomatik filtre yok.</p>
      </div>
    </>}
  </Panel>;
}
