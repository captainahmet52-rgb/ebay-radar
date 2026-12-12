"use client";

// Kategori profili: en fazla 5 kategori seç; hiçbiri seçili değilse depodaki TÜM kategoriler yüklenir.

import { useMemo, useState } from "react";
import { Layers, Search } from "lucide-react";
import type { UploadProfileView } from "@/lib/ebay/upload-profile";
import { MAX_UPLOAD_CATEGORIES } from "@/lib/ebay/upload-strategy";

interface Props {
  view: UploadProfileView;
  busy: boolean;
  onChange: (categories: string[]) => void;
}

const fmt = (n: number) => n.toLocaleString("tr-TR");

export function ProfileCategories({ view, busy, onChange }: Props) {
  const [q, setQ] = useState("");
  const selected = view.profile.uploadCategories;
  const full = selected.length >= MAX_UPLOAD_CATEGORIES;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return view.categories.filter((c) => !needle || c.category.toLowerCase().includes(needle));
  }, [view.categories, q]);

  function toggle(name: string) {
    const on = selected.includes(name);
    if (!on && full) return;
    onChange(on ? selected.filter((c) => c !== name) : [...selected, name]);
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
          <Layers className="h-4 w-4 text-violet-400" /> Kategori profili
          <span className="text-xs font-normal text-slate-400">
            ({selected.length}/{MAX_UPLOAD_CATEGORIES} seçili)
          </span>
        </p>
        {selected.length > 0 && (
          <button className="text-xs text-violet-300 hover:text-violet-200" disabled={busy} onClick={() => onChange([])}>
            Seçimi temizle (hepsi)
          </button>
        )}
      </div>

      <p className="text-xs text-slate-400 mb-2">
        Mağazan yalnız seçtiğin kategorilerden ürün yükler; hiçbirini seçmezsen tüm kategoriler yüklenir.{" "}
        <span className="text-violet-300">Premium</span> = satış kanıtı olan ve kâr × talep skoru en iyi %25 içinde olan ürün.
      </p>

      {view.categories.length === 0 ? (
        <p className="text-xs text-slate-500">Depoda henüz kategori bilgisi yok — tüm hazır ürünler yüklenir.</p>
      ) : (
        <>
          <div className="relative mb-2">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Kategori ara…"
              className="w-full bg-slate-800/60 border border-slate-600/60 rounded-lg pl-8 pr-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500"
            />
          </div>
          <div className="max-h-64 overflow-y-auto grid gap-1.5 sm:grid-cols-2 pr-1">
            {rows.map((c) => {
              const on = selected.includes(c.category);
              const disabled = busy || (!on && full);
              return (
                <button
                  key={c.category}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggle(c.category)}
                  className={`text-left rounded-lg border px-3 py-2 transition-colors disabled:opacity-40 ${
                    on
                      ? "border-violet-500/70 bg-violet-500/15"
                      : "border-slate-700/50 bg-slate-800/30 hover:border-violet-500/40"
                  }`}
                >
                  <span className="block text-sm text-slate-100 truncate">{c.category}</span>
                  <span className="block text-xs text-slate-400">
                    {fmt(c.ready)} ürün hazır · <span className="text-violet-300">{fmt(c.premium)} premium</span>
                  </span>
                </button>
              );
            })}
            {rows.length === 0 && <p className="text-xs text-slate-500 col-span-full">Eşleşen kategori yok.</p>}
          </div>
        </>
      )}
      {selected.length > 0 && view.uncategorized > 0 && (
        <p className="text-xs text-slate-500 mt-2">
          Kategorisi bilinmeyen {fmt(view.uncategorized)} ürün, kategori seçili olduğu sürece yüklenmez.
        </p>
      )}
    </div>
  );
}
