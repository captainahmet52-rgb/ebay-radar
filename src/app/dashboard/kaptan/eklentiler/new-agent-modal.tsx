"use client";

// "Yeni eklenti ekle": solda adımlar, sağda anahtar alma formu (anahtar BİR KEZ gösterilir).
import { useState } from "react";
import { Check, Copy, KeyRound, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ETSY_STEPS, INSTALL_STEPS } from "./guide-view";
import { FIELD, NEW_AGENT_ROLES, readJson, type ServerLite } from "./types";

export function NewAgentModal({ servers, onClose, onCreated }: { servers: ServerLite[]; onClose: () => void; onCreated: () => void }) {
  const openServers = servers.filter((s) => s.status === "active");
  const [name, setName] = useState("");
  const [serverId, setServerId] = useState("");
  const [role, setRole] = useState("stock");
  const [market, setMarket] = useState("US");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/kaptan/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || undefined, role, market, serverId }),
      });
      const j = await readJson<{ key: string; name: string }>(r);
      if (!r.ok) throw new Error(j.error || "Anahtar alınamadı");
      setResult({ key: j.key, name: j.name });
      onCreated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Anahtar alınamadı");
    } finally {
      setBusy(false);
    }
  }

  async function copy(key: string) {
    await navigator.clipboard.writeText(key);
    setCopied(true);
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-auto rounded-2xl border border-violet-500/30 bg-slate-950 shadow-2xl shadow-violet-500/10">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <p className="font-bold">Yeni eklenti ekle</p>
          <button onClick={onClose} aria-label="Kapat" className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid gap-5 p-5 md:grid-cols-2">
          <ol className="list-decimal pl-5 space-y-2 text-sm text-slate-300">
            {(role === "etsy_rank" ? ETSY_STEPS : INSTALL_STEPS).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>

          <div className="space-y-3">
            <p className="text-sm font-bold text-slate-200">Anahtarını al</p>
            {result ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                <p className="text-xs text-amber-200">
                  <b>{result.name}</b> hazır. Bu anahtar <b>bir kez</b> gösterilir — kopyala, VDS&apos;teki eklentiye yapıştır.
                </p>
                <code className="block text-xs font-mono break-all text-white">{result.key}</code>
                <button onClick={() => void copy(result.key)} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110">
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? "Kopyalandı" : "Kopyala"}
                </button>
              </div>
            ) : (
              <>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ad (isteğe bağlı — boşsa otomatik)" className={cn(FIELD, "w-full")} />
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Hangi sunucuya kuruyorsun? *</label>
                  <select value={serverId} onChange={(e) => setServerId(e.target.value)} className={cn(FIELD, "w-full")}>
                    <option value="">Sunucu seç…</option>
                    {openServers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.ip ? ` · ${s.ip}` : ""}
                      </option>
                    ))}
                  </select>
                  {openServers.length === 0 && (
                    <p className="text-xs text-amber-300 mt-1">
                      Henüz sunucu yok — önce <a href="/dashboard/kaptan/sunucular" className="underline">Sunucular</a> sayfasından ekle.
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Çalışma türü</label>
                    <select value={role} onChange={(e) => setRole(e.target.value)} className={cn(FIELD, "w-full")}>
                      {NEW_AGENT_ROLES.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {role !== "erank" && role !== "etsy_rank" && (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">{role === "ebay_sales" ? "eBay sitesi" : "Amazon sitesi"}</label>
                    <select value={market} onChange={(e) => setMarket(e.target.value)} className={cn(FIELD, "w-full")}>
                      <option value="US">{role === "ebay_sales" ? "eBay US" : "Amazon US"}</option>
                      <option value="UK">{role === "ebay_sales" ? "eBay UK" : "Amazon UK"}</option>
                    </select>
                  </div>
                  )}
                </div>
                {err && <p className="text-xs text-rose-300">{err}</p>}
                <button
                  disabled={busy || !serverId}
                  onClick={() => void create()}
                  className="inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} Anahtar al
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
