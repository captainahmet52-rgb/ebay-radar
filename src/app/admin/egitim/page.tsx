"use client";

import { useState } from "react";
import useSWR from "swr";
import { TRAINING_PLATFORMS, videoThumbUrl, type TrainingPlatform } from "@/lib/training-videos";

interface Video {
  id: string;
  title: string;
  description: string | null;
  youtubeId: string;
  platform: TrainingPlatform;
  sortOrder: number;
  active: boolean;
}

const fetcher = (url: string) => fetch(url).then((r) => r.json()) as Promise<{ items: Video[] }>;
const input = "px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-sm";
const label = (k: string) => TRAINING_PLATFORMS.find((p) => p.key === k)?.label ?? k;

async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
  if (res?.ok) return null;
  const data = (await res?.json().catch(() => ({}))) as { error?: string };
  return data?.error ?? "Olmadı";
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({ title: "", url: "", description: "", platform: "genel" as TrainingPlatform, sortOrder: "0" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const err = await send("/api/admin/training-videos", "POST", {
      title: form.title,
      url: form.url,
      description: form.description || null,
      platform: form.platform,
      sortOrder: Number(form.sortOrder) || 0,
    });
    setBusy(false);
    setMsg(err ?? "Eklendi");
    if (!err) {
      setForm({ ...form, title: "", url: "", description: "" });
      onDone();
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 mb-6 grid gap-2 md:grid-cols-2">
      <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Başlık (örn. eBay mağazası nasıl bağlanır)" maxLength={120} className={input} />
      <input required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="Site yolu (/videos/egitim/...mp4) ya da YouTube linki" className={input} />
      <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Kısa açıklama (isteğe bağlı)" maxLength={500} rows={2} className={`${input} md:col-span-2`} />
      <div className="flex gap-2 items-center">
        <select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value as TrainingPlatform })} className={input}>
          {TRAINING_PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <input value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} inputMode="numeric" title="Sıra (küçük önce)" className={`${input} w-20`} />
      </div>
      <div className="flex items-center gap-3">
        <button disabled={busy} className="px-4 py-1.5 rounded bg-pink-600/80 hover:bg-pink-600 text-sm disabled:opacity-50">Video ekle</button>
        {msg && <span className={`text-xs ${msg === "Eklendi" ? "text-green-400" : "text-red-400"}`}>{msg}</span>}
      </div>
    </form>
  );
}

export default function AdminTrainingPage() {
  const { data, mutate } = useSWR("/api/admin/training-videos", fetcher);
  const [msg, setMsg] = useState("");

  async function patch(id: string, body: Partial<Video>) {
    setMsg((await send(`/api/admin/training-videos/${id}`, "PATCH", body)) ?? "");
    void mutate();
  }

  async function remove(v: Video) {
    if (!window.confirm(`"${v.title}" silinsin mi?`)) return;
    setMsg((await send(`/api/admin/training-videos/${v.id}`, "DELETE")) ?? "");
    void mutate();
  }

  return (
    <div className="max-w-5xl">
      <h1 className="text-xl font-bold mb-1">Eğitim Videoları</h1>
      <p className="text-sm text-slate-400 mb-4">
        Videoyu kendi sitemizde (/videos/egitim/) barındırabilir veya YouTube linki girebilirsin. Kullanıcılar panelde (Eğitim Videoları) ve Etsy panelinde izler.
      </p>
      <AddForm onDone={() => void mutate()} />
      {msg && <p className="text-xs text-red-400 mb-2">{msg}</p>}
      <div className="grid gap-2">
        {(data?.items ?? []).map((v) => (
          <div key={v.id} className={`flex flex-wrap items-center gap-2 sm:gap-3 rounded-lg border border-slate-800 p-2 ${v.active ? "" : "opacity-50"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={videoThumbUrl(v.youtubeId)} alt="" className="w-28 aspect-video object-cover rounded" />
            <div className="min-w-0 flex-1 basis-40">
              <p className="text-sm font-semibold truncate">{v.title}</p>
              <p className="text-xs text-slate-500">{label(v.platform)} · sıra {v.sortOrder}</p>
            </div>
            <select value={v.platform} onChange={(e) => void patch(v.id, { platform: e.target.value as TrainingPlatform })} className={input}>
              {TRAINING_PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <input
              defaultValue={v.sortOrder}
              onBlur={(e) => Number(e.target.value) !== v.sortOrder && void patch(v.id, { sortOrder: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              inputMode="numeric"
              className={`${input} w-16`}
              title="Sıra"
            />
            <button onClick={() => void patch(v.id, { active: !v.active })} className="text-xs px-2.5 py-2 sm:py-1 rounded border border-slate-700">
              {v.active ? "Yayında" : "Gizli"}
            </button>
            <button onClick={() => void remove(v)} className="text-xs text-slate-400 hover:text-red-400">Sil</button>
          </div>
        ))}
        {data && data.items.length === 0 && <p className="text-sm text-slate-500">Henüz video yok.</p>}
      </div>
    </div>
  );
}
