"use client";

// Sunucu ekle / düzenle formu. Şifre alanı YOK — erişim bilgisi panele konmaz.
import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { FIELD, PASSWORD_HINT, type ServerRow } from "./types";

export interface ServerFormValues {
  name: string;
  ip: string;
  provider: string;
  monthlyUsd: string;
  note: string;
}

const EMPTY: ServerFormValues = { name: "", ip: "", provider: "", monthlyUsd: "", note: "" };

export function valuesOf(s: ServerRow): ServerFormValues {
  return { name: s.name, ip: s.ip ?? "", provider: s.provider ?? "", monthlyUsd: s.monthlyUsd == null ? "" : String(s.monthlyUsd), note: s.note ?? "" };
}

export function ServerForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ServerFormValues;
  submitLabel: string;
  onSubmit: (body: Record<string, unknown>) => Promise<string | null>;
  onCancel?: () => void;
}) {
  const [v, setV] = useState<ServerFormValues>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof ServerFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));

  async function submit() {
    const usd = v.monthlyUsd.trim();
    const monthlyUsd = usd === "" ? null : Number(usd.replace(",", "."));
    if (monthlyUsd !== null && (!Number.isInteger(monthlyUsd) || monthlyUsd < 0)) return setErr("Aylık ücret tam dolar olmalı (ör. 12)");
    setBusy(true);
    setErr(null);
    const e = await onSubmit({ name: v.name, ip: v.ip, provider: v.provider, monthlyUsd, note: v.note });
    setBusy(false);
    if (e) return setErr(e);
    if (!initial) setV(EMPTY);
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input value={v.name} onChange={set("name")} maxLength={60} placeholder="Ad (ör. VDS-1)" className={FIELD} />
        <input value={v.ip} onChange={set("ip")} maxLength={64} placeholder="IP adresi" className={FIELD} />
        <input value={v.provider} onChange={set("provider")} maxLength={60} placeholder="Sağlayıcı (ör. Hetzner)" className={FIELD} />
        <div className={cn(FIELD, "flex items-center gap-1 p-0 pl-3")}>
          <span className="text-slate-400">$</span>
          <input value={v.monthlyUsd} onChange={set("monthlyUsd")} inputMode="numeric" placeholder="Aylık ücret ($)" className="w-full bg-transparent px-2 py-2 outline-none" />
        </div>
      </div>
      <textarea value={v.note} onChange={set("note")} maxLength={500} rows={2} placeholder="Not (isteğe bağlı)" className={cn(FIELD, "w-full")} />
      <p className="text-xs text-amber-200/80">{PASSWORD_HINT}</p>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      <div className="flex gap-2">
        <button
          disabled={busy || !v.name.trim()}
          onClick={() => void submit()}
          className="inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} {submitLabel}
        </button>
        {onCancel && (
          <button onClick={onCancel} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white px-3">
            <X className="w-4 h-4" /> Vazgeç
          </button>
        )}
      </div>
    </div>
  );
}
