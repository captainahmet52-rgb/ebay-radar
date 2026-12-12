"use client";

// Kaptan Paneli → Sunucular: VDS'lerin listesi, aylık maliyet, hangi sunucuda hangi eklenti.
import { useCallback, useEffect, useState } from "react";
import { Loader2, Server } from "lucide-react";
import { ServerCard } from "./server-card";
import { ServerForm } from "./server-form";
import type { ServersData } from "./types";

const REFRESH_MS = 60_000;

async function call(url: string, method: string, body?: Record<string, unknown>): Promise<string | null> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (r.ok) return null;
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  return j.error || "İşlem yapılamadı";
}

export default function SunucularPage() {
  const [data, setData] = useState<ServersData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/servers", { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as ServersData & { error?: string };
      if (!r.ok) throw new Error(j.error || "Sunucular alınamadı");
      setData(j);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Sunucular alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const after = async (p: Promise<string | null>) => {
    const e = await p;
    if (!e) await load();
    return e;
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-600/20 via-slate-900 to-cyan-600/10 p-5 flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500 to-violet-600 grid place-items-center">
          <Server className="w-6 h-6 text-white" />
        </div>
        <div>
          <p className="text-xl font-black">
            {data ? `${data.activeCount} sunucu · Aylık toplam ${data.monthlyTotalUsd.toLocaleString("tr-TR")} $` : "Yükleniyor…"}
          </p>
          <p className="text-xs text-slate-400">Kapatılan sunucular toplama girmez.</p>
        </div>
      </div>

      <details className="rounded-xl border border-slate-800 bg-slate-900/60 p-4" open={data?.servers.length === 0}>
        <summary className="cursor-pointer text-sm font-bold text-slate-200">➕ Sunucu ekle</summary>
        <div className="mt-3">
          <ServerForm submitLabel="Ekle" onSubmit={(body) => after(call("/api/kaptan/servers", "POST", body))} />
        </div>
      </details>

      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!data && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {data && data.servers.length === 0 && <p className="text-sm text-slate-400">Henüz sunucu yok — yukarıdan ekle.</p>}
      <div className="space-y-3">
        {data?.servers.map((s) => (
          <ServerCard
            key={s.id}
            server={s}
            onPatch={(id, body) => after(call(`/api/kaptan/servers/${id}`, "PATCH", body))}
            onDelete={(id) => after(call(`/api/kaptan/servers/${id}`, "DELETE"))}
          />
        ))}
      </div>
    </div>
  );
}
