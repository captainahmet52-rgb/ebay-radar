"use client";

// Bugün → Günün raporu: yazdıkça kendiliğinden kaydolur (PUT), "Raporu gönder" ile sahibe özet gider (POST).
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD, GRADIENT_BTN, INPUT } from "./ui";

interface Form {
  callsTalked: string;
  salesCount: string;
  callNotes: string;
  whatsappMinutes: 0 | 30 | 60;
  whatsappReplied: string;
  opsNote: string;
  percentDone: number;
  completed: boolean;
}

const AUTOSAVE_MS = 900;
const MAX_TEXT = 2000;
const MINUTES: { value: 0 | 30 | 60; label: string }[] = [
  { value: 0, label: "Bakmadım" },
  { value: 30, label: "30 dk" },
  { value: 60, label: "1 saat" },
];

const toInt = (v: string) => Math.max(0, Math.min(10_000, Math.floor(Number(v) || 0)));

function toPatch(f: Form) {
  return {
    callsTalked: toInt(f.callsTalked),
    salesCount: toInt(f.salesCount),
    callNotes: f.callNotes.slice(0, MAX_TEXT),
    whatsappMinutes: f.whatsappMinutes,
    whatsappReplied: toInt(f.whatsappReplied),
    opsNote: f.opsNote.slice(0, MAX_TEXT),
    percentDone: f.percentDone,
    completed: f.completed,
  };
}

function fromReport(r: Record<string, unknown>): Form {
  return {
    callsTalked: String(r.callsTalked ?? 0),
    salesCount: String(r.salesCount ?? 0),
    callNotes: String(r.callNotes ?? ""),
    whatsappMinutes: r.whatsappMinutes === 30 || r.whatsappMinutes === 60 ? r.whatsappMinutes : 0,
    whatsappReplied: String(r.whatsappReplied ?? 0),
    opsNote: String(r.opsNote ?? ""),
    percentDone: Number(r.percentDone ?? 0),
    completed: Boolean(r.completed),
  };
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-slate-400">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 5))} inputMode="numeric" className={INPUT} />
    </label>
  );
}

export function ReportForm({ onSubmitted }: { onSubmitted: () => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/kaptan/report", { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Rapor alınamadı");
        setForm(fromReport(j.report));
        setSubmittedAt(j.report.submittedAt ?? null);
      } catch (e) {
        setLoadErr(e instanceof Error ? e.message : "Rapor alınamadı");
      }
    })();
  }, []);

  const update = useCallback((patch: Partial<Form>) => {
    dirty.current = true;
    setSaveState("pending");
    setMsg(null);
    setForm((f) => (f ? { ...f, ...patch } : f));
  }, []);

  useEffect(() => {
    if (!dirty.current || !form || submitting) return;
    const t = setTimeout(async () => {
      setSaveState("saving");
      try {
        const r = await fetch("/api/kaptan/report", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toPatch(form)),
        });
        if (!r.ok) throw new Error();
        dirty.current = false;
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [form, submitting]);

  async function submit() {
    if (!form) return;
    setSubmitting(true);
    setMsg(null);
    try {
      const r = await fetch("/api/kaptan/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPatch(form)),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Rapor gönderilemedi");
      dirty.current = false;
      setSaveState("saved");
      setSubmittedAt(j.report?.submittedAt ?? new Date().toISOString());
      setMsg({ ok: true, text: "Rapor gönderildi — eline sağlık ⚓" });
      onSubmitted();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Rapor gönderilemedi" });
    } finally {
      setSubmitting(false);
    }
  }

  if (loadErr) return <p className="text-sm text-rose-300">{loadErr}</p>;
  if (!form) {
    return (
      <p className="text-sm text-slate-400 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Rapor yükleniyor…
      </p>
    );
  }

  const saveText = { idle: "", pending: "Yazıyorsun…", saving: "Kaydediliyor…", saved: "Kaydedildi ✓", error: "Kaydedilemedi — tekrar dene" }[saveState];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-black">Günün raporu</h3>
        <span className={cn("text-xs", saveState === "error" ? "text-rose-300" : "text-slate-500")}>{saveText}</span>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className={cn(CARD, "space-y-3")}>
          <p className="text-sm font-bold">Satış aramaları</p>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Konuşulan kişi" value={form.callsTalked} onChange={(v) => update({ callsTalked: v })} />
            <NumberField label="Satış sayısı" value={form.salesCount} onChange={(v) => update({ salesCount: v })} />
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">Kimlerle konuştun, ne oldu?</span>
            <textarea value={form.callNotes} onChange={(e) => update({ callNotes: e.target.value })} maxLength={MAX_TEXT} rows={4} className={INPUT} />
          </label>
        </div>

        <div className={cn(CARD, "space-y-3")}>
          <p className="text-sm font-bold">Akşam WhatsApp</p>
          <div className="inline-flex rounded-lg border border-slate-700 overflow-hidden" role="group" aria-label="WhatsApp süresi">
            {MINUTES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => update({ whatsappMinutes: m.value })}
                aria-pressed={form.whatsappMinutes === m.value}
                className={cn(
                  "px-3 py-1.5 text-xs font-semibold transition",
                  form.whatsappMinutes === m.value ? "bg-gradient-to-r from-cyan-600 to-violet-600 text-white" : "text-slate-300 hover:bg-slate-800"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <NumberField label="Kaç kişiye cevap verdin?" value={form.whatsappReplied} onChange={(v) => update({ whatsappReplied: v })} />
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">Eklentiler ve diğer işler</span>
            <textarea value={form.opsNote} onChange={(e) => update({ opsNote: e.target.value })} maxLength={MAX_TEXT} rows={3} className={INPUT} />
          </label>
        </div>
      </div>

      <div className={cn(CARD, "space-y-3")}>
        <label className="block space-y-1">
          <span className="text-sm font-bold">
            Bugünün yüzde kaçı tamam? <span className="text-cyan-300">%{form.percentDone}</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={form.percentDone}
            onChange={(e) => update({ percentDone: Number(e.target.value) })}
            className="w-full accent-cyan-500"
          />
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-slate-200">
          <input type="checkbox" checked={form.completed} onChange={(e) => update({ completed: e.target.checked })} /> Bugünkü görevlerimi tamamladım
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={submitting} onClick={() => void submit()} className={GRADIENT_BTN}>
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} {submittedAt ? "Raporu güncelle" : "Raporu gönder"}
          </button>
          {submittedAt && !msg && (
            <span className="text-xs text-emerald-300">
              Gönderildi · {new Date(submittedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
          {msg && <span className={cn("text-xs", msg.ok ? "text-emerald-300" : "text-rose-300")}>{msg.text}</span>}
        </div>
      </div>
    </section>
  );
}
