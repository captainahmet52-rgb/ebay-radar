"use client";

// Sunucuya göre gruplanmış eklenti listesi: başlık (ad, ip · sağlayıcı, x/y açık, satır içi not) + kartlar.
import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { isActiveLiveness } from "@/lib/kaptan/agent-status";
import { AgentCard } from "./agent-card";
import { FIELD, readJson, type AgentView, type ServerLite } from "./types";

function NoteEditor({ server, onSaved }: { server: ServerLite; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(server.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/kaptan/servers/${server.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: text }),
      });
      if (!r.ok) throw new Error((await readJson(r)).error || "Not kaydedilemedi");
      setEditing(false);
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Not kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button onClick={() => setEditing(true)} className="text-xs text-slate-400 hover:text-cyan-300 text-left">
        {server.note ? `📝 ${server.note}` : "📝 Bu sunucuya not ekle"}
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        autoFocus
        value={text}
        maxLength={500}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void save()}
        placeholder="ör. RDP şifresi Kaptan'da, ayın 5'inde yenilenir"
        className={cn(FIELD, "flex-1 min-w-[220px] py-1.5")}
      />
      <button onClick={() => void save()} disabled={busy} className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Kaydet
      </button>
      <button onClick={() => setEditing(false)} className="text-xs text-slate-400 hover:text-white">Vazgeç</button>
      <p className="w-full text-[11px] text-slate-500">Şifre yazma — erişim bilgisi panele konmaz.</p>
      {err && <p className="w-full text-xs text-rose-300">{err}</p>}
    </div>
  );
}

export function ServerGroup({
  server,
  agents,
  servers,
  onChanged,
}: {
  /** null → "Sunucu seçilmemiş" grubu */
  server: ServerLite | null;
  agents: AgentView[];
  servers: ServerLite[];
  onChanged: () => void;
}) {
  const open = agents.filter((a) => isActiveLiveness(a.liveness)).length;
  const closed = server?.status === "closed";
  return (
    <div className={cn("space-y-2", closed && "opacity-60")}>
      <div className="space-y-1">
        <p className="text-sm font-bold text-slate-200 flex flex-wrap items-center gap-x-2">
          {server ? server.name : "Sunucu seçilmemiş"}
          {server && (server.ip || server.provider) && (
            <span className="text-xs font-normal text-slate-500">{[server.ip, server.provider].filter(Boolean).join(" · ")}</span>
          )}
          {closed && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-700/60 text-slate-300">Kapatıldı</span>}
          <span
            className={cn(
              "text-[11px] font-bold px-2 py-0.5 rounded-full border",
              agents.length === 0 || open === agents.length ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" : "text-amber-300 bg-amber-500/10 border-amber-500/30"
            )}
          >
            {open}/{agents.length} açık
          </span>
        </p>
        {server ? <NoteEditor key={server.note ?? ""} server={server} onSaved={onChanged} /> : <p className="text-xs text-slate-500">Bu eklentilerin ⚙ düğmesinden sunucusunu seç.</p>}
      </div>
      <div className="rounded-xl border border-slate-800 divide-y divide-slate-800 bg-slate-900/60">
        {agents.length === 0 ? (
          <p className="p-3 text-xs text-slate-500">Bu sunucuda henüz eklenti yok.</p>
        ) : (
          agents.map((a) => <AgentCard key={a.id} agent={a} servers={servers} onChanged={onChanged} />)
        )}
      </div>
    </div>
  );
}
