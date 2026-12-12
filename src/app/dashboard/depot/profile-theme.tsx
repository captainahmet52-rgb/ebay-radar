"use client";

// Tema araması: İngilizce anahtar kelimeyle eşleşen hazır ürünleri say, "önce bunları yükle" (7 gün).

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { THEME_CHIPS } from "@/lib/ebay/upload-strategy";

interface Props {
  view: UploadProfileView;
  busy: boolean;
  onPrioritize: (keyword: string | null) => void;
}

export function ProfileTheme({ view, busy, onPrioritize }: Props) {
  const [keyword, setKeyword] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accountId = view.account.id;

  async function search(word: string) {
    setKeyword(word);
    setErr(null);
    setCount(null);
    if (word.trim().length < 2) return;
    setCounting(true);
    try {
      const res = await fetch(`/api/ebay/accounts/${accountId}/upload-plan?keyword=${encodeURIComponent(word)}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "Aranamadı");
      setCount(j.count as number);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Aranamadı");
    } finally {
      setCounting(false);
    }
  }

  const active = view.profile.priorityActive && view.profile.priorityKeyword;
  const until = view.profile.priorityUntil ? new Date(view.profile.priorityUntil).toLocaleDateString("tr-TR") : null;

  return (
    <div>
      <p className="text-sm font-semibold text-slate-200 flex items-center gap-1.5 mb-1">
        <Sparkles className="h-4 w-4 text-violet-400" /> Tema / mevsim (öncelikli yükleme)
      </p>
      <p className="text-xs text-slate-400 mb-2">
        İngilizce bir kelime yaz: başlığında geçen ürünler 7 gün boyunca <b>ÖNCE</b> yüklenir, sonra normal sıra devam eder.
      </p>

      <div className="flex flex-wrap gap-1.5 mb-2">
        {THEME_CHIPS.map((c) => (
          <button
            key={c.keyword}
            type="button"
            disabled={busy}
            onClick={() => search(c.keyword)}
            className="rounded-full border border-slate-700/60 bg-slate-800/40 px-3 py-1 text-xs text-slate-200 hover:border-violet-500/50 disabled:opacity-40"
          >
            {c.label} <span className="text-slate-500">({c.keyword})</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <input
          value={keyword}
          maxLength={40}
          onChange={(e) => {
            setKeyword(e.target.value);
            setCount(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && search(keyword)}
          placeholder="ör. Christmas"
          className="w-48 bg-slate-800/60 border border-slate-600/60 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500"
        />
        <Button size="sm" variant="ghost" onClick={() => search(keyword)} loading={counting} disabled={counting || keyword.trim().length < 2}>
          Say
        </Button>
        <Button size="sm" onClick={() => onPrioritize(keyword.trim())} disabled={busy || keyword.trim().length < 2}>
          Önce bunları yükle
        </Button>
      </div>

      {count !== null && (
        <p className="text-xs text-slate-300 mt-2">
          <b className="text-white">{count.toLocaleString("tr-TR")}</b> hazır ürün eşleşiyor (seçili kategori ve fiyat bandı içinde).
        </p>
      )}
      {err && <p className="text-xs text-amber-300 mt-2">{err}</p>}

      {active && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
          Aktif tema: <b>{view.profile.priorityKeyword}</b>
          {until && <span className="text-violet-300/80">— {until} tarihine kadar</span>}
          <button className="ml-auto text-violet-300 underline" disabled={busy} onClick={() => onPrioritize(null)}>
            Temayı kaldır
          </button>
        </div>
      )}
    </div>
  );
}
