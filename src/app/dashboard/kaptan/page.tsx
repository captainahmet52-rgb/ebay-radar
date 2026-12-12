"use client";

// Kaptan Paneli — auto order operatörünün (ve admin'in) ekranı.
// Üstte durum şeridi (bot çevrimiçi mi, elle bakılacak iş, eklentiler); altta sekmeler.
import { useCallback, useEffect, useState } from "react";
import { Anchor, Bot, Loader2, Puzzle } from "lucide-react";
import { cn } from "@/lib/utils";
import { OrdersTab } from "./orders-tab";
import { AgentsTab, type ScannerSummary } from "./agents-tab";
import { SettingsTab } from "./settings-tab";

interface Status {
  role: "admin" | "operator";
  counts: { attention: number; queue: number; placedToday: number; placing: number };
  bot: { lastSeenAt: string | null; online: boolean; busy: boolean; version: string | null };
  scanners: ScannerSummary;
  absorbed: { totalUsd: number; orders: number } | null;
  chargeDue: { totalUsd: number; orders: number } | null;
}

type Tab = "orders" | "agents" | "settings";
const TABS: { key: Tab; label: string }[] = [
  { key: "orders", label: "Siparişler" },
  { key: "agents", label: "Eklentiler" },
  { key: "settings", label: "Ayarlar" },
];
const REFRESH_MS = 60_000;

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "ok" | "warn" }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
      <p className="text-xs text-slate-400">{label}</p>
      <p
        className={cn(
          "text-lg font-bold mt-0.5",
          tone === "bad" && "text-rose-300",
          tone === "ok" && "text-emerald-300",
          tone === "warn" && "text-amber-300"
        )}
      >
        {value}
      </p>
    </div>
  );
}

export default function KaptanPage() {
  const [tab, setTab] = useState<Tab>("orders");
  const [status, setStatus] = useState<Status | null>(null);
  const [denied, setDenied] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/kaptan/status", { cache: "no-store" });
    if (r.status === 401 || r.status === 403) return setDenied(true);
    if (r.ok) setStatus(await r.json());
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (denied) {
    return (
      <div className="max-w-xl mx-auto mt-16 text-center space-y-2">
        <Anchor className="w-10 h-10 mx-auto text-slate-600" />
        <p className="font-semibold">Bu sayfa yalnız Kaptan ve yönetici içindir.</p>
      </div>
    );
  }

  const bot = status?.bot;
  const lastSeen = bot?.lastSeenAt ? new Date(bot.lastSeenAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500 to-violet-600 grid place-items-center shadow-lg shadow-cyan-500/20">
          <Anchor className="w-6 h-6 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-black">Kaptan Paneli</h1>
          <p className="text-sm text-slate-400">Auto order siparişleri ve tarama eklentileri</p>
        </div>
      </div>

      {!status ? (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      ) : (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5" /> Sipariş botu
            </p>
            <p className={cn("text-lg font-bold mt-0.5 inline-flex items-center gap-2", bot?.online ? "text-emerald-300" : "text-rose-300")}>
              <span className={cn("w-2 h-2 rounded-full", bot?.online ? "bg-emerald-400" : "bg-rose-400")} />
              {bot?.online ? (bot.busy ? "Çalışıyor" : "Hazır") : "Kapalı"}
            </p>
            {lastSeen && <p className="text-[11px] text-slate-500">son sinyal {lastSeen}</p>}
          </div>
          <Stat label="Elle bakılacak" value={String(status.counts.attention)} tone={status.counts.attention > 0 ? "bad" : "ok"} />
          <Stat label="Sırada" value={String(status.counts.queue)} />
          <Stat label="Son 24 saatte verilen" value={String(status.counts.placedToday)} tone="ok" />
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
              <Puzzle className="w-3.5 h-3.5" /> Eklentiler
            </p>
            <p className="text-lg font-bold mt-0.5">
              {status.scanners.online}/{status.scanners.total}
            </p>
            <p className={cn("text-[11px]", status.scanners.captcha > 0 ? "text-amber-300" : "text-slate-500")}>
              {status.scanners.captcha > 0 ? `${status.scanners.captcha} CAPTCHA/dinlenmede` : `bugün ${status.scanners.today.toLocaleString("tr-TR")} kontrol`}
            </p>
          </div>
        </div>
      )}

      {status?.absorbed && (
        <p className="text-sm text-slate-300 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3">
          Bu ay <b>stok kontrol hatası farkı</b> (Lean&apos;in ödediği): <b>${status.absorbed.totalUsd.toFixed(2)}</b> · {status.absorbed.orders} sipariş
          <span className="text-slate-500"> — yalnız sen görürsün</span>
        </p>
      )}

      {status?.chargeDue && status.chargeDue.orders > 0 && (
        <p className="text-sm text-slate-300 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          Verilmiş ama <b>bakiye yetmediği için çekilemeyen</b> tutar: <b>${status.chargeDue.totalUsd.toFixed(2)}</b> · {status.chargeDue.orders} sipariş
          <span className="text-slate-500"> — satıcı bakiye yükleyince otomatik çekilir · yalnız sen görürsün</span>
        </p>
      )}

      <div className="flex gap-1 border-b border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors",
              tab === t.key ? "border-cyan-400 text-white" : "border-transparent text-slate-400 hover:text-white"
            )}
          >
            {t.label}
            {t.key === "orders" && (status?.counts.attention ?? 0) > 0 && (
              <span className="ml-2 text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300">{status?.counts.attention}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "orders" && <OrdersTab onChanged={() => void load()} />}
      {tab === "agents" && <AgentsTab summary={status?.scanners ?? null} onChanged={() => void load()} />}
      {tab === "settings" && <SettingsTab isAdmin={status?.role === "admin"} />}
    </div>
  );
}
