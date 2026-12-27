"use client";

import { useState } from "react";
import useSWR from "swr";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";

const ROWS = [
  { kind: "thanks", label: "Sipariş gelince teşekkür" },
  { kind: "shipped", label: "Kargoya verilince" },
  { kind: "delivered", label: "Teslim edilince" },
] as const;

interface Setting {
  enabled: boolean;
  text: string;
  defaultText: string;
  sent30d: number;
  failed30d: number;
}

export function OrderMessagesCard() {
  const { data, error, mutate } = useSWR<{ data: Record<string, Setting> }>("/api/messages/order-messages", fetcher);
  return (
    <Card className="ln-oto-mesaj p-4 space-y-3">
      <h2 className="text-base font-semibold text-white">Sipariş mesajları</h2>
      <p className="text-sm text-amber-300">
        Başka bir programda otomatik mesaj açıksa önce onu kapat, yoksa alıcıya iki kez gider.
      </p>
      {error ? (
        <p className="text-sm text-red-300">Ayarlar yüklenemedi. Sayfayı yenile.</p>
      ) : !data ? (
        <div className="shimmer h-24 rounded-xl" />
      ) : (
        ROWS.map((r) => (
          <Row key={r.kind} kind={r.kind} label={r.label} setting={data.data[r.kind]} onSaved={() => mutate()} />
        ))
      )}
    </Card>
  );
}

function Row({ kind, label, setting, onSaved }: { kind: string; label: string; setting: Setting; onSaved: () => unknown }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const text = draft ?? setting.text;

  async function save(patch: { enabled?: boolean; text?: string }) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/messages/order-messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...patch }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Kaydedilemedi");
      await onSaved();
      if (patch.text !== undefined) setDraft(null);
      setMsg({ ok: true, text: "Kaydedildi" });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Kaydedilemedi" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-700/40 bg-slate-800/40 p-3 space-y-2">
      <label className="flex min-h-10 items-center gap-2 text-sm font-medium text-white">
        <input
          type="checkbox"
          role="switch"
          className="h-5 w-5 accent-violet-600"
          checked={setting.enabled}
          disabled={busy}
          onChange={(e) => save({ enabled: e.target.checked })}
        />
        {label}
        <span className="text-xs font-normal text-slate-400">{setting.enabled ? "Açık" : "Kapalı"}</span>
      </label>
      {kind === "delivered" && (
        <p className="text-xs text-slate-400">Teslim bilgisi Amazon taramasından gelir; eklenti kurulu değilse gitmez.</p>
      )}
      <details>
        <summary className="flex min-h-10 cursor-pointer items-center text-sm text-violet-400">Metni gör / düzenle</summary>
        <div className="space-y-2 pt-1">
        <textarea
          aria-label={`${label} mesajı`}
          value={text}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={1500}
          rows={4}
          className="w-full rounded-xl bg-slate-900/60 border border-slate-700/50 px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500/60"
        />
        <p className="text-xs text-slate-400">
          {"{item}"} ürün adı, {"{tracking}"} takip numarası, {"{carrier}"} kargo firması. Son 30 gün: {setting.sent30d} gitti
          {setting.failed30d > 0 && `, ${setting.failed30d} gitmedi`}.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" loading={busy} disabled={text === setting.text} onClick={() => save({ text })}>
            Kaydet
          </Button>
          <Button size="sm" variant="ghost" disabled={busy || text === setting.defaultText} onClick={() => setDraft(setting.defaultText)}>
            Varsayılana dön
          </Button>
        </div>
        </div>
      </details>
      {msg && (
        <span role="status" className={msg.ok ? "text-xs text-emerald-400" : "text-xs text-red-300"}>
          {msg.text}
        </span>
      )}
    </div>
  );
}
