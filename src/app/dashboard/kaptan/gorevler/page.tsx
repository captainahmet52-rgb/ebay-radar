"use client";

// Kaptan Paneli → Görevler: sistemin kendi bulduğu işler + adminin elle verdikleri.
// "Yaptım" sorunu yeniden ölçer; düzelmediyse "Hâlâ: …" der.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronDown, Circle, Loader2, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD, GRADIENT_BTN, INPUT, notifyKaptanRefresh } from "../_components/ui";

interface TaskView {
  id: string;
  kind: string;
  title: string;
  howTo: string;
  priority: "normal" | "urgent";
  status: string;
  note: string | null;
  lastCheck: string | null;
  openedAt: string;
  closedAt: string | null;
  daysOpen: number;
}

const REFRESH_MS = 60_000;
const CLOSED_LABEL: Record<string, { text: string; cls: string }> = {
  auto_resolved: { text: "kendiliğinden düzeldi", cls: "text-emerald-300 border-emerald-500/30" },
  done: { text: "yapıldı", cls: "text-cyan-300 border-cyan-500/30" },
  cancelled: { text: "iptal edildi", cls: "text-slate-400 border-slate-600" },
};

function dateText(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) : "";
}

function TaskRow({ t, isAdmin, onChanged }: { t: TaskView; isAdmin: boolean; onChanged: () => void }) {
  const [openHow, setOpenHow] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setResult(null);
    try {
      const r = await fetch(`/api/kaptan/tasks/${t.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "İşlem yapılamadı");
      if (body.action === "recheck") setResult({ ok: Boolean(j.ok), text: String(j.message ?? "") });
      onChanged();
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "İşlem yapılamadı" });
    } finally {
      setBusy(false);
    }
  }

  const urgent = t.priority === "urgent";
  return (
    <div className={cn(CARD, urgent && "border-rose-500/40 bg-rose-500/5")}>
      <div className="flex items-start gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void act({ action: "recheck", note })}
          aria-label="Yaptım olarak işaretle"
          className="mt-0.5 shrink-0 text-slate-500 hover:text-emerald-300 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Circle className="w-5 h-5" />}
        </button>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-sm">{t.title}</p>
            <span
              className={cn(
                "text-[11px] font-bold px-2 py-0.5 rounded-full border",
                urgent ? "text-rose-200 bg-rose-500/15 border-rose-500/40" : "text-slate-300 bg-slate-800 border-slate-700"
              )}
            >
              {urgent ? "Acil" : "Normal"}
            </span>
            {t.daysOpen >= 1 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full text-amber-200 bg-amber-500/15 border border-amber-500/30">⏰ {t.daysOpen} gün gecikti</span>
            )}
            {t.kind === "manual" && <span className="text-[11px] text-violet-300">yöneticiden</span>}
          </div>

          <button type="button" onClick={() => setOpenHow((v) => !v)} className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-white">
            <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", openHow && "rotate-180")} /> Ne yapmalıyım?
          </button>
          {openHow && <p className="text-xs text-slate-300 leading-relaxed rounded-lg bg-slate-950/40 border border-slate-800 p-3 whitespace-pre-wrap">{t.howTo}</p>}

          {t.lastCheck && !result && <p className="text-xs text-amber-200">{t.lastCheck}</p>}

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder="İstersen not yaz (isteğe bağlı)"
              className={cn(INPUT, "!w-auto flex-1 min-w-[180px] !py-1.5 text-xs")}
            />
            <button type="button" disabled={busy} onClick={() => void act({ action: "recheck", note })} className={GRADIENT_BTN}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Yaptım ✓
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={busy}
                onClick={() => window.confirm("Bu görev iptal edilsin mi?") && void act({ action: "cancel" })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-rose-300 disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" /> İptal et
              </button>
            )}
          </div>
          {result && <p className={cn("text-xs font-semibold", result.ok ? "text-emerald-300" : "text-amber-200")}>{result.text}</p>}
        </div>
      </div>
    </div>
  );
}

function NewTaskForm({ onCreated }: { onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [howTo, setHowTo] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/kaptan/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, howTo, priority: urgent ? "urgent" : "normal" }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Görev eklenemedi");
      setTitle("");
      setHowTo("");
      setUrgent(false);
      onCreated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Görev eklenemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn(CARD, "space-y-2")}>
      <p className="text-sm font-bold inline-flex items-center gap-2">
        <Plus className="w-4 h-4 text-cyan-400" /> Kaptan&apos;a görev ver (yalnız yönetici)
      </p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Görev başlığı" className={INPUT} />
      <textarea value={howTo} onChange={(e) => setHowTo(e.target.value)} maxLength={2000} rows={3} placeholder="Ne yapmalı? (adım adım)" className={INPUT} />
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Acil
        </label>
        <button type="button" disabled={busy || title.trim().length < 3} onClick={() => void submit()} className={GRADIENT_BTN}>
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Görevi ekle
        </button>
        {err && <p className="text-xs text-rose-300">{err}</p>}
      </div>
    </div>
  );
}

export default function GorevlerPage() {
  const [data, setData] = useState<{ open: TaskView[]; closed: TaskView[] } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/tasks", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Görevler alınamadı");
      setData({ open: j.open ?? [], closed: j.closed ?? [] });
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Görevler alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
    void (async () => {
      try {
        const r = await fetch("/api/kaptan/status", { cache: "no-store" });
        if (r.ok) setIsAdmin((await r.json()).role === "admin");
      } catch {
        // admin formu gizli kalır
      }
    })();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  function changed() {
    void load();
    notifyKaptanRefresh();
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-lg font-black">Yapılacaklar{data ? ` (${data.open.length})` : ""}</h2>
        {err && (
          <p className="text-sm text-rose-300 inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> {err}
          </p>
        )}
        {!data && !err && (
          <p className="text-sm text-slate-400 inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
          </p>
        )}
        {data && data.open.length === 0 && <p className={cn(CARD, "text-sm text-slate-300")}>Yapılacak iş yok — sakin deniz ⚓</p>}
        {data?.open.map((t) => (
          <TaskRow key={t.id} t={t} isAdmin={isAdmin} onChanged={changed} />
        ))}
      </section>

      {isAdmin && <NewTaskForm onCreated={changed} />}

      <section className="space-y-3">
        <h2 className="text-lg font-black">Son 14 günde bitenler</h2>
        {data && data.closed.length === 0 && <p className="text-sm text-slate-400">Henüz biten iş yok.</p>}
        <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40">
          {data?.closed.map((t) => {
            const label = CLOSED_LABEL[t.status] ?? { text: t.status, cls: "text-slate-400 border-slate-600" };
            return (
              <div key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <p className="text-sm flex-1 min-w-0 text-slate-300">{t.title}</p>
                <span className={cn("text-[11px] px-2 py-0.5 rounded-full border", label.cls)}>{label.text}</span>
                <span className="text-xs text-slate-500">{dateText(t.closedAt)}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
