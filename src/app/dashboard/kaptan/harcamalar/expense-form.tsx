"use client";

// "Harcama yaz" formu. Kendi cebinden → iade bekler (sahibe Telegram gider); şirket → sadece kayıt.
import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ServerOption {
  id: string;
  name: string;
  status: string;
}

const FIELD = "rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm focus:border-cyan-500 outline-none";
const KINDS = [
  { key: "vds", label: "VDS / sunucu" },
  { key: "chatgpt", label: "ChatGPT hesabı" },
  { key: "proxy", label: "Proxy" },
  { key: "other", label: "Diğer" },
];

/** İstanbul takvim günü (tarayıcının saat diliminden bağımsız). */
function todayIstanbul(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

export function ExpenseForm({ servers, onSaved }: { servers: ServerOption[]; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [paidBy, setPaidBy] = useState<"self" | "company">("self");
  const [kind, setKind] = useState("vds");
  const [spentOn, setSpentOn] = useState(todayIstanbul());
  const [serverId, setServerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function save() {
    const amountUsd = Number(amount.replace(",", "."));
    if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 10_000) return setErr("Tutar 0 ile 10.000 $ arasında olmalı");
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const r = await fetch("/api/kaptan/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountUsd, description, paidBy, kind, spentOn, serverId: serverId || null }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || "Kaydedilemedi");
      setAmount("");
      setDescription("");
      setServerId("");
      setOk(paidBy === "self" ? "Kaydedildi — yöneticiye haber gitti, iade bekliyor." : "Kaydedildi.");
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
      <p className="text-sm font-bold">🧾 Harcama yaz</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className={cn(FIELD, "flex items-center gap-1 p-0 pl-3")}>
          <span className="text-slate-400">$</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Tutar ($)" className="w-full bg-transparent px-2 py-2 outline-none" />
        </div>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Ne için? (ör. VDS-2 aylık ücreti)" className={cn(FIELD, "sm:col-span-1 lg:col-span-2")} />
        <input type="date" value={spentOn} max={todayIstanbul()} onChange={(e) => setSpentOn(e.target.value)} className={FIELD} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-slate-700 p-0.5">
          {(
            [
              ["self", "Ben ödedim"],
              ["company", "Şirket"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setPaidBy(k)}
              className={cn("px-3 py-1.5 text-xs font-bold rounded-md", paidBy === k ? "bg-violet-600/50 text-white" : "text-slate-400 hover:text-white")}
            >
              {label}
            </button>
          ))}
        </div>
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}>
          {KINDS.map((k) => (
            <option key={k.key} value={k.key}>{k.label}</option>
          ))}
        </select>
        <select value={serverId} onChange={(e) => setServerId(e.target.value)} className={FIELD}>
          <option value="">Sunucu (isteğe bağlı)</option>
          {servers.filter((s) => s.status === "active").map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <button
          disabled={busy || !amount.trim() || !description.trim()}
          onClick={() => void save()}
          className="inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Kaydet
        </button>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {ok && <p className="text-xs text-emerald-300">{ok}</p>}
    </div>
  );
}
