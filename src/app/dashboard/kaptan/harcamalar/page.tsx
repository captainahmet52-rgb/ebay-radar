"use client";

// Kaptan Paneli → Harcamalar. Kaptan kendi harcamasını yazar; admin hepsini görür ve iade kararını verir.
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { ExpenseList as ExpenseListData } from "@/lib/kaptan/expenses";
import { ExpenseForm, type ServerOption } from "./expense-form";
import { ExpenseList } from "./expense-list";

const usd = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

function Tile({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={tone === "warn" ? "text-xl font-bold mt-0.5 text-amber-300" : "text-xl font-bold mt-0.5"}>{value}</p>
    </div>
  );
}

export default function HarcamalarPage() {
  const [data, setData] = useState<ExpenseListData | null>(null);
  const [servers, setServers] = useState<ServerOption[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([fetch("/api/kaptan/expenses", { cache: "no-store" }), fetch("/api/kaptan/servers", { cache: "no-store" })]);
      const j = (await r.json().catch(() => ({}))) as ExpenseListData & { error?: string };
      if (!r.ok) throw new Error(j.error || "Harcamalar alınamadı");
      setData(j);
      if (s.ok) setServers(((await s.json()) as { servers: ServerOption[] }).servers);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Harcamalar alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Tile label="💵 İade bekleyen" value={data ? usd(data.pendingRefundUsd) : "…"} tone={data && data.pendingRefundUsd > 0 ? "warn" : undefined} />
        <Tile label="📅 Bu ay toplam" value={data ? usd(data.monthTotalUsd) : "…"} />
      </div>

      <ExpenseForm servers={servers} onSaved={() => void load()} />

      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!data && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {data && <ExpenseList expenses={data.expenses} isAdmin={data.role === "admin"} onDecided={() => void load()} />}
    </div>
  );
}
