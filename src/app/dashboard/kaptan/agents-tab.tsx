"use client";

// Kaptan Paneli → Eklentiler: VDS'lerdeki tarama eklentileri. Çevrimiçi mi, bugün kaç ürün,
// CAPTCHA'da mı; yeni eklenti anahtarı (bir kez gösterilir), durdur / devam ettir / sil.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Copy, KeyRound, Loader2, Pause, Play, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface Agent {
  id: string;
  name: string;
  role: string;
  roleLabel: string;
  market: string;
  vds: string | null;
  keyHint: string;
  status: string;
  online: boolean;
  lastSeenAt: string | null;
  version: string | null;
  today: number;
  total: number;
  restUntil: string | null;
  lastError: string | null;
}
interface QueueRow {
  kind: string;
  market: string;
  status: string;
  count: number;
}
export interface ScannerSummary {
  total: number;
  online: number;
  captcha: number;
  today: number;
  markets: {
    market: string;
    products: number;
    stockAgents: number;
    onlineStockAgents: number;
    dailyCapacity: number;
    enough: boolean;
    needAgents: number;
  }[];
}

const ROLES = [
  { key: "stock", label: "Stok kontrol" },
  { key: "product", label: "Ürün verisi" },
  { key: "asin", label: "ASIN toplayıcı" },
];
const REFRESH_MS = 60_000;

function statusBadge(a: Agent): { text: string; cls: string } {
  if (a.status === "disabled") return { text: "Durduruldu", cls: "text-slate-400 bg-slate-700/40 border-slate-600" };
  if (a.status === "captcha") return { text: "CAPTCHA — RDP'den elle çöz", cls: "text-rose-300 bg-rose-500/10 border-rose-500/30" };
  if (a.status === "resting") {
    const until = a.restUntil ? new Date(a.restUntil).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : "";
    return { text: `Dinleniyor${until ? ` (${until}'e kadar)` : ""}`, cls: "text-amber-300 bg-amber-500/10 border-amber-500/30" };
  }
  if (!a.online) return { text: "Çevrimdışı", cls: "text-rose-300 bg-rose-500/10 border-rose-500/30" };
  return { text: "Çalışıyor", cls: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" };
}

function NewAgent({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("stock");
  const [market, setMarket] = useState("US");
  const [vds, setVds] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/kaptan/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, role, market, vds: vds || null }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Oluşturulamadı");
      setKey(j.key);
      setName("");
      onCreated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Oluşturulamadı");
    } finally {
      setBusy(false);
    }
  }

  const field = "rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-500 outline-none";
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
      <p className="text-sm font-bold inline-flex items-center gap-2">
        <Plus className="w-4 h-4 text-cyan-400" /> Yeni eklenti ekle
      </p>
      <div className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ad (ör. VDS1-Stok-03)" className={cn(field, "flex-1 min-w-[160px]")} />
        <select value={role} onChange={(e) => setRole(e.target.value)} className={field}>
          {ROLES.map((r) => (
            <option key={r.key} value={r.key}>{r.label}</option>
          ))}
        </select>
        <select value={market} onChange={(e) => setMarket(e.target.value)} className={field}>
          <option value="US">Amazon US</option>
          <option value="UK">Amazon UK</option>
        </select>
        <input value={vds} onChange={(e) => setVds(e.target.value)} placeholder="VDS (ör. VDS-1)" className={cn(field, "w-32")} />
        <button
          disabled={busy || !name.trim()}
          onClick={() => void create()}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />} Anahtar oluştur
        </button>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {key && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
          <p className="text-xs text-amber-200 mb-2">Bu anahtar <b>bir kez</b> gösterilir — kopyala, VDS&apos;teki eklentinin Ayarlar&apos;ına yapıştır.</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-xs font-mono break-all text-white">{key}</code>
            <button onClick={() => void navigator.clipboard.writeText(key)} className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-white">
              <Copy className="w-3.5 h-3.5" /> Kopyala
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AgentsTab({ summary, onChanged }: { summary: ScannerSummary | null; onChanged: () => void }) {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [queues, setQueues] = useState<QueueRow[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/agents", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Eklentiler alınamadı");
      setAgents(j.agents ?? []);
      setQueues(j.queues ?? []);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Eklentiler alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  async function act(id: string, method: "PATCH" | "DELETE", body?: Record<string, unknown>) {
    if (method === "DELETE" && !window.confirm("Bu eklenti silinsin mi? Anahtarı bir daha çalışmaz.")) return;
    const r = await fetch(`/api/kaptan/agents/${id}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      setErr(j.error || "İşlem yapılamadı");
    }
    void load();
    onChanged();
  }

  const pending = queues.filter((q) => q.status === "pending").reduce((s, q) => s + q.count, 0);
  const groups = new Map<string, Agent[]>();
  for (const a of agents ?? []) {
    const k = a.vds || "VDS atanmamış";
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }

  return (
    <div className="space-y-4">
      {summary?.markets.map((m) =>
        m.enough ? null : (
          <div key={m.market} className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
            <p className="text-sm text-amber-100">
              <b>VDS ekle:</b> Amazon {m.market}&apos;de {m.products.toLocaleString("tr-TR")} ürün takipte, {m.stockAgents} stok eklentisi günde en çok{" "}
              {m.dailyCapacity.toLocaleString("tr-TR")} ürüne bakabiliyor. Her ürüne günde 1 kez bakmak için <b>{m.needAgents}</b> stok eklentisi daha lazım.
            </p>
          </div>
        )
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {summary?.markets.map((m) => (
          <div key={m.market} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Amazon {m.market} stok kontrolü</p>
            <p className="text-lg font-bold mt-1">
              {m.onlineStockAgents}/{m.stockAgents} eklenti çalışıyor
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {m.products.toLocaleString("tr-TR")} ürün · günlük kapasite {m.dailyCapacity.toLocaleString("tr-TR")}
            </p>
          </div>
        ))}
      </div>
      {pending > 0 && <p className="text-xs text-slate-400">Radar kuyruğunda bekleyen iş: {pending}</p>}

      <NewAgent onCreated={() => void load()} />

      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!agents && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {agents && agents.length === 0 && <p className="text-sm text-slate-400">Henüz eklenti yok — yukarıdan anahtar oluştur.</p>}

      {[...groups.entries()].map(([vds, list]) => (
        <div key={vds} className="space-y-2">
          <p className="text-sm font-bold text-slate-300">
            {vds} <span className="text-slate-500 font-normal">· {list.length} eklenti</span>
          </p>
          <div className="rounded-xl border border-slate-800 divide-y divide-slate-800 bg-slate-900/60">
            {list.map((a) => {
              const b = statusBadge(a);
              return (
                <div key={a.id} className="p-3 flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">
                      {a.name} <span className="text-xs text-slate-500 font-normal">· {a.roleLabel} · {a.market} · …{a.keyHint}</span>
                    </p>
                    <p className="text-xs text-slate-400">
                      Bugün {a.today} · toplam {a.total.toLocaleString("tr-TR")}
                      {a.lastSeenAt && ` · son görülme ${new Date(a.lastSeenAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}`}
                      {a.version && ` · v${a.version}`}
                    </p>
                    {a.lastError && <p className="text-xs text-amber-200">{a.lastError}</p>}
                  </div>
                  <span className={cn("text-[11px] font-bold px-2 py-0.5 rounded-full border", b.cls)}>{b.text}</span>
                  {a.status === "disabled" || a.status === "captcha" || a.status === "resting" ? (
                    <button onClick={() => void act(a.id, "PATCH", { action: "resume" })} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-white">
                      <Play className="w-3.5 h-3.5" /> {a.status === "captcha" ? "Çözdüm, devam" : "Devam"}
                    </button>
                  ) : (
                    <button onClick={() => void act(a.id, "PATCH", { action: "disable" })} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white">
                      <Pause className="w-3.5 h-3.5" /> Durdur
                    </button>
                  )}
                  <button onClick={() => void act(a.id, "DELETE")} className="text-slate-500 hover:text-rose-300" aria-label="Sil">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
