"use client";

// Tek sunucu kartı: ad, ip · sağlayıcı · $/ay, x/y açık, eklenti çipleri; Düzenle / Kapatıldı / Sil.
import { useState } from "react";
import { Pencil, Power, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DOT_CLASS } from "../eklentiler/types";
import { ServerForm, valuesOf } from "./server-form";
import type { ServerRow } from "./types";

const ROLE_SHORT: Record<string, string> = { stock: "Stok", product: "Ürün", asin: "ASIN" };

export function ServerCard({ server, onPatch, onDelete }: { server: ServerRow; onPatch: (id: string, body: Record<string, unknown>) => Promise<string | null>; onDelete: (id: string) => Promise<string | null> }) {
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const closed = server.status === "closed";
  const meta = [server.ip, server.provider, server.monthlyUsd != null ? `${server.monthlyUsd} $/ay` : null].filter(Boolean).join(" · ");

  async function run(p: Promise<string | null>) {
    setErr(await p);
  }

  return (
    <div className={cn("rounded-xl border bg-slate-900/60 p-4 space-y-3", closed ? "border-slate-800 opacity-60" : "border-slate-800")}>
      {editing ? (
        <ServerForm
          initial={valuesOf(server)}
          submitLabel="Kaydet"
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            const e = await onPatch(server.id, body);
            if (!e) setEditing(false);
            return e;
          }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold flex flex-wrap items-center gap-2">
                {server.name}
                {closed ? (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-700/60 text-slate-300">Kapatıldı</span>
                ) : (
                  <span
                    className={cn(
                      "text-[11px] font-bold px-2 py-0.5 rounded-full border",
                      server.totalAgents === 0 || server.openAgents === server.totalAgents
                        ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                        : "text-amber-300 bg-amber-500/10 border-amber-500/30"
                    )}
                  >
                    {server.openAgents}/{server.totalAgents} açık
                  </span>
                )}
              </p>
              {meta && <p className="text-xs text-slate-400 mt-0.5">{meta}</p>}
              {server.note && <p className="text-xs text-slate-400 mt-1">📝 {server.note}</p>}
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold">
              <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1 text-slate-300 hover:text-white">
                <Pencil className="w-3.5 h-3.5" /> Düzenle
              </button>
              <button
                onClick={() => void run(onPatch(server.id, { status: closed ? "active" : "closed" }))}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
              >
                <Power className="w-3.5 h-3.5" /> {closed ? "Yeniden aç" : "Kapatıldı"}
              </button>
              <button
                onClick={() => {
                  if (window.confirm(`${server.name} silinsin mi?`)) void run(onDelete(server.id));
                }}
                className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" /> Sil
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {server.agents.length === 0 ? (
              <span className="text-xs text-slate-500">Bu sunucuda eklenti yok.</span>
            ) : (
              server.agents.map((a) => (
                <span key={a.id} className="inline-flex items-center gap-1.5 text-xs rounded-full border border-slate-700 bg-slate-950/50 px-2.5 py-1">
                  <span className={cn("w-2 h-2 rounded-full", DOT_CLASS[a.liveness])} />
                  {a.name} <span className="text-slate-500">{ROLE_SHORT[a.role] ?? a.role} · {a.market}</span>
                </span>
              ))
            )}
          </div>
        </>
      )}
      {err && <p className="text-xs text-rose-300">{err}</p>}
    </div>
  );
}
