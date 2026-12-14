"use client";

// Tek eklenti kartı: renkli nokta + ad, canlılık metni, ⚙ sunucu değiştir, "Çalışıyor mu? Kontrol et".
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pause, Play, Settings, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DOT_CLASS, FIELD, fmt, readJson, TEXT_CLASS, type AgentView, type ServerLite } from "./types";

const POLL_MS = 10_000;
const POLL_MAX = 12; // 12 × 10 sn = 2 dakika

type CheckState = { phase: "idle" } | { phase: "polling"; reason: string; n: number } | { phase: "ok" } | { phase: "stopped"; reason: string };

interface CheckReply {
  liveness: string;
  reason: string;
}

export function AgentCard({ agent, servers, onChanged }: { agent: AgentView; servers: ServerLite[]; onChanged: () => void }) {
  const [gear, setGear] = useState(false);
  const [check, setCheck] = useState<CheckState>({ phase: "idle" });
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const poll = useCallback(
    async (n: number) => {
      let reply: CheckReply | null = null;
      try {
        const r = await fetch(`/api/kaptan/agents/${agent.id}/check`, { method: "POST" });
        if (r.ok) reply = (await r.json()) as CheckReply;
      } catch {
        reply = null;
      }
      if (!alive.current) return;
      if (!reply) return setCheck({ phase: "stopped", reason: "Kontrol edilemedi — bağlantını kontrol edip tekrar dene." });
      if (reply.liveness === "working") {
        setCheck({ phase: "ok" });
        onChanged();
        return;
      }
      // İnsan müdahalesi gereken durumlarda beklemenin anlamı yok
      if (reply.liveness === "captcha" || reply.liveness === "disabled" || n >= POLL_MAX) {
        const waited = n >= POLL_MAX ? " 2 dakika bekledim, yeni haber gelmedi." : "";
        return setCheck({ phase: "stopped", reason: reply.reason + waited });
      }
      setCheck({ phase: "polling", reason: reply.reason, n });
      timer.current = setTimeout(() => void poll(n + 1), POLL_MS);
    },
    [agent.id, onChanged]
  );

  function startCheck() {
    if (timer.current) clearTimeout(timer.current);
    setCheck({ phase: "polling", reason: "Kontrol ediliyor…", n: 1 });
    void poll(1);
  }

  async function act(method: "PATCH" | "DELETE", body?: Record<string, unknown>) {
    if (method === "DELETE" && !window.confirm("Bu eklenti silinsin mi? Anahtarı bir daha çalışmaz.")) return;
    setErr(null);
    const r = await fetch(`/api/kaptan/agents/${agent.id}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) setErr((await readJson(r)).error || "İşlem yapılamadı");
    else setGear(false);
    onChanged();
  }

  const alerted = agent.alert !== null;
  const stopped = agent.liveness === "disabled" || agent.liveness === "captcha" || agent.liveness === "resting";
  const openServers = servers.filter((s) => s.status === "active" || s.id === agent.serverId);

  return (
    <div className={cn("p-3 space-y-2", alerted && "border-l-4 border-rose-500 bg-rose-500/10")}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold inline-flex items-center gap-2">
            <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", alerted ? "bg-rose-500" : DOT_CLASS[agent.liveness])} />
            {agent.name}
            <span className="text-xs text-slate-500 font-normal">· …{agent.keyHint}</span>
            {alerted && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-200">{agent.alert === "stuck" ? "Takıldı" : "Doğrulama"}</span>}
          </p>
          <p className={cn("text-xs mt-0.5", alerted ? "text-rose-300 font-semibold" : TEXT_CLASS[agent.liveness])}>{agent.livenessText}</p>
          <p className="text-xs text-slate-400">
            {agent.roleLabel} · {agent.market} · bugün {fmt(agent.today)} ürün
            {agent.version && ` · v${agent.version}`}
          </p>
          {agent.lastError && <p className="text-xs text-amber-200">{agent.lastError}</p>}
        </div>

        {stopped ? (
          <button onClick={() => void act("PATCH", { action: "resume" })} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-white">
            <Play className="w-3.5 h-3.5" /> {agent.liveness === "captcha" ? "Çözdüm, devam" : "Devam"}
          </button>
        ) : (
          <button onClick={() => void act("PATCH", { action: "disable" })} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white">
            <Pause className="w-3.5 h-3.5" /> Durdur
          </button>
        )}
        <button
          onClick={startCheck}
          disabled={check.phase === "polling"}
          className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-60"
        >
          {check.phase === "polling" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Çalışıyor mu? Kontrol et
        </button>
        <button onClick={() => setGear((g) => !g)} className={cn("text-slate-500 hover:text-white", gear && "text-cyan-300")} aria-label="Ayarlar">
          <Settings className="w-4 h-4" />
        </button>
        <button onClick={() => void act("DELETE")} className="text-slate-500 hover:text-rose-300" aria-label="Sil">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {gear && (
        <div className="rounded-lg border border-slate-700/60 bg-slate-950/40 p-3 flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-400">Hangi sunucuda?</label>
          <select
            value={agent.serverId ?? ""}
            onChange={(e) => void act("PATCH", { serverId: e.target.value || null })}
            className={cn(FIELD, "min-w-[180px]")}
          >
            <option value="">Sunucu seçilmemiş</option>
            {openServers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.ip ? ` · ${s.ip}` : ""}
              </option>
            ))}
          </select>
        </div>
      )}

      {check.phase === "polling" && (
        <p className="text-xs text-slate-300 rounded-lg bg-slate-800/60 px-3 py-2">
          <Loader2 className="w-3 h-3 animate-spin inline mr-1" />
          {check.reason} <span className="text-slate-500">(her 10 sn&apos;de bir bakıyorum, en çok 2 dk)</span>
        </p>
      )}
      {check.phase === "ok" && <p className="text-xs font-bold text-emerald-300 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2">Çalışıyor ✅</p>}
      {check.phase === "stopped" && <p className="text-xs text-amber-100 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2">{check.reason}</p>}
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}
