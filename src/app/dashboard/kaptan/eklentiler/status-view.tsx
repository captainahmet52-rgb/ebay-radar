"use client";

// Eklentiler → Durum: stok kontrol hesabı, rol satırları, sunucuya göre eklentiler, kapasite ayrıntısı.
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { roleAdvice, throttledPlaces, throttleWarning, type AdviceRole } from "@/lib/kaptan/capacity-advice";
import { ServerGroup } from "./server-group";
import { fmt, ROLE_OPTIONS, type AgentCapacity, type AgentsData, type AgentView } from "./types";

const ROLE_HELP: Record<string, string> = {
  stock: "Takipteki ürünlerin Amazon'daki fiyat ve stoğuna bakar; eBay ilanlarını güncel tutan asıl iş budur.",
  product: "Radar'ın istediği ürün sayfalarını okur (fiyat, puan, yorum sayısı); yeni ürün bulmaya yarar.",
  asin: "Amazon'da kelime arar, bulduğu ASIN'leri Radar'a yollar; yeni ürün fikri toplar.",
};

export function sumRole(capacity: AgentCapacity[], role: string) {
  const rows = capacity.filter((c) => c.role === role);
  return {
    active: rows.reduce((s, c) => s + c.active, 0),
    target: rows.reduce((s, c) => s + c.target, 0),
    total: rows.reduce((s, c) => s + c.total, 0),
    workload: rows.reduce((s, c) => s + c.workload, 0),
    done: rows.reduce((s, c) => s + c.doneLast24h, 0),
    enough: rows.every((c) => c.enough),
    slow: rows.some((c) => c.slow),
    rows,
  };
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "bad" }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={cn("text-xl font-bold mt-0.5", tone === "ok" && "text-emerald-300", tone === "bad" && "text-amber-300")}>{value}</p>
      {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
    </div>
  );
}

function StockCalc({ capacity }: { capacity: AgentCapacity[] }) {
  const stock = sumRole(capacity, "stock");
  const canLookDaily = stock.rows.reduce((s, c) => s + c.active * c.perAgentDaily, 0);
  const lines = stock.rows.filter((c) => c.workload > 0);
  return (
    <div className="space-y-3">
      <p className="text-sm font-bold text-slate-300">🧮 Stok kontrol hesabı</p>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Tile label="Stok kontrolündeki ürün" value={fmt(stock.workload)} />
        <Tile label="Şu an günde bakılabilen" value={fmt(canLookDaily)} sub="açık eklenti × günlük hız" tone={canLookDaily >= stock.workload ? "ok" : "bad"} />
        <Tile label="Son 24 saatte bakılan" value={fmt(stock.done)} />
        <Tile
          label="Günde 1 bakış için gereken"
          value={`${stock.target} eklenti`}
          sub={stock.enough ? "yeterli ✓" : `eksik · ${Math.max(0, stock.target - stock.active)} eklenti daha`}
          tone={stock.enough ? "ok" : "bad"}
        />
      </div>
      <p className="text-xs text-slate-400">
        {lines.length === 0
          ? "Stok kontrolüne giren ürün yok; eBay'e ürün yüklenince burası dolar."
          : lines
              .map((c) => `Amazon ${c.market}: ${fmt(c.workload)} ürün ÷ eklenti başına günde ~${fmt(c.perAgentDaily)} bakış (${c.measured ? "ölçülen hız" : "tahmin"}) = ${c.target} eklenti gerekir (${c.active} açık)`)
              .join(" · ")}
        . Her ürüne günde en az 1 kez bakılmalı.
      </p>
    </div>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-amber-200 w-full">
      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-300" />
      <span>{children}</span>
    </p>
  );
}

function RoleRows({ capacity }: { capacity: AgentCapacity[] }) {
  return (
    <div className="rounded-xl border border-slate-800 divide-y divide-slate-800 bg-slate-900/60">
      {ROLE_OPTIONS.map((r) => {
        const s = sumRole(capacity, r.key);
        const advice = roleAdvice(capacity, r.key as AdviceRole);
        return (
          <div key={r.key} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <p className="text-sm font-semibold w-44">{r.short}</p>
            <p className={cn("text-sm font-bold", s.enough ? "text-emerald-300" : "text-amber-300")}>
              {s.active}/{s.target} açık {s.enough ? "✓" : "· eksik"}
            </p>
            <p className="text-xs text-slate-400 flex-1 min-w-[240px]">{ROLE_HELP[r.key]}</p>
            {advice.map((t) => (
              <Warn key={t}>{t}</Warn>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function ThrottleWarnings({ agents, servers }: { agents: AgentView[]; servers: AgentsData["servers"] }) {
  const names = Object.fromEntries(servers.map((s) => [s.id, s.name]));
  const places = throttledPlaces(agents, names);
  if (places.length === 0) return null;
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 space-y-1.5">
      {places.map((p) => (
        <Warn key={p}>{throttleWarning(p)}</Warn>
      ))}
    </div>
  );
}

function CapacityDetails({ capacity }: { capacity: AgentCapacity[] }) {
  return (
    <details className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <summary className="cursor-pointer text-sm font-bold text-slate-300">📈 Kapasite ayrıntısı</summary>
      <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
        {capacity.map((c) => (
          <li key={`${c.role}-${c.market}`} className="flex flex-wrap gap-x-3">
            <b className="w-32">{ROLE_OPTIONS.find((r) => r.key === c.role)?.short} · {c.market}</b>
            <span>{c.active}/{c.target} açık ({c.total} kayıtlı)</span>
            <span className="text-slate-500">
              iş yükü {fmt(c.workload)} · eklenti başına günde ~{fmt(c.perAgentDaily)} ({c.measured ? "ölçülen" : "tahmin"}) · bugün yapılan {fmt(c.doneLast24h)}
              {c.backlog > 0 && ` · kuyruk ${fmt(c.backlog)}${c.backlogDays != null ? ` (~${c.backlogDays} gün)` : ""}`}
            </span>
            <span className={c.enough ? "text-emerald-300" : "text-amber-300"}>{c.enough ? "yeterli" : "eksik"}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function StatusView({ data, onChanged }: { data: AgentsData; onChanged: () => void }) {
  const { agents, servers, capacity } = data;
  const unassigned = agents.filter((a) => !a.serverId || !servers.some((s) => s.id === a.serverId));
  // Boş ama açık sunucular da görünsün; kapalı sunucu yalnız eklentisi varsa
  const shown = servers.filter((s) => s.status === "active" || agents.some((a) => a.serverId === s.id));
  return (
    <div className="space-y-5">
      <StockCalc capacity={capacity} />
      <ThrottleWarnings agents={agents} servers={servers} />
      <RoleRows capacity={capacity} />
      {agents.length === 0 && <p className="text-sm text-slate-400">Henüz eklenti yok — yukarıdan &quot;Yeni eklenti ekle&quot; ile anahtar al.</p>}
      {unassigned.length > 0 && <ServerGroup server={null} agents={unassigned} servers={servers} onChanged={onChanged} />}
      {shown.map((s) => (
        <ServerGroup key={s.id} server={s} agents={agents.filter((a) => a.serverId === s.id)} servers={servers} onChanged={onChanged} />
      ))}
      <CapacityDetails capacity={capacity} />
    </div>
  );
}
