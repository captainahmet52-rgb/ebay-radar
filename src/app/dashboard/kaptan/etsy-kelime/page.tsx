"use client";

// Kaptan Paneli → Etsy kelime: eRank eklentisinin durumu, kelime ekleme, kuyruk ve kelime deposu.
import { useCallback, useEffect, useState } from "react";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { CARD, GRADIENT_BTN, INPUT } from "../_components/ui";

interface Data {
  items: { keyword: string; category: string | null; subCategory: string | null; avgSearches: number | null; competition: number | null; difficulty: number | null; good: boolean }[];
  total: number;
  pageSize: number;
  queue: Record<string, number>;
  agents: { id: string; name: string; status: string; online: boolean; searches: number; quotaUsed: number | null; quotaLimit: number | null; lastError: string | null }[];
}

const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString("tr-TR"));

export default function EtsyKelimePage() {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState({ q: "", category: "", good: false, page: 1 });
  const [add, setAdd] = useState({ keywords: "", category: "", subCategory: "" });
  const subs = ETSY_CATALOG.find((c) => c.name === add.category)?.subCategories ?? [];

  const load = useCallback(async () => {
    const sp = new URLSearchParams({ q: filter.q, category: filter.category, good: filter.good ? "1" : "", page: String(filter.page) });
    try {
      const r = await fetch(`/api/kaptan/etsy-keywords?${sp}`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      setData((await r.json()) as Data);
    } catch {
      setMsg("Kelimeler alınamadı");
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setMsg(null);
    const r = await fetch("/api/kaptan/etsy-keywords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keywords: add.keywords, category: add.category || undefined, subCategory: add.subCategory || undefined }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { added?: number; error?: string } | null;
    if (!r?.ok) return setMsg(j?.error ?? "Eklenemedi");
    setMsg(`${j?.added} kelime sıraya alındı`);
    setAdd({ ...add, keywords: "" });
    void load();
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-5">
      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">eRank eklentisi</h2>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- zip indirme, sayfa geçişi değil */}
          <a href="/api/kaptan/agents/extension?ext=erank" download className="text-xs font-bold text-cyan-300 underline">
            Eklentiyi indir
          </a>
        </div>
        {data && data.agents.length === 0 && <p className="text-sm text-slate-400 mt-2">Henüz eRank eklentisi yok. Eklentiler sayfasından &quot;eRank kelime&quot; türünde anahtar al.</p>}
        {data?.agents.map((a) => (
          <p key={a.id} className="text-sm mt-2">
            <span className={a.online ? "text-emerald-300" : "text-rose-300"}>{a.online ? "Bağlı" : "Bağlı değil"}</span> · {a.name} · bugün {a.searches} arama · hak{" "}
            {fmt(a.quotaUsed)} / {fmt(a.quotaLimit)}
            {a.status !== "active" && <span className="text-amber-300"> · {a.status === "disabled" ? "kapalı" : "doğrulama bekliyor"}</span>}
            {a.lastError && <span className="text-amber-300"> · {a.lastError}</span>}
          </p>
        ))}
        {data && (
          <p className="text-xs text-slate-400 mt-2">
            Kuyruk: {fmt(data.queue.pending ?? 0)} bekliyor · {fmt(data.queue.leased ?? 0)} aranıyor · {fmt(data.queue.done ?? 0)} bitti · {fmt(data.queue.failed ?? 0)} başarısız
          </p>
        )}
      </div>

      <div className={`${CARD} space-y-2`}>
        <h2 className="font-bold">Kelime ekle</h2>
        <textarea aria-label="Kelimeler" rows={3} className={INPUT} placeholder="Her satıra bir İngilizce kelime" value={add.keywords} onChange={(e) => setAdd({ ...add, keywords: e.target.value })} />
        <div className="flex flex-wrap gap-2">
          <select aria-label="Eklenecek kategori" className={`${INPUT} sm:w-48`} value={add.category} onChange={(e) => setAdd({ ...add, category: e.target.value, subCategory: "" })}>
            <option value="">Kategorisiz</option>
            {ETSY_CATALOG.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
          <select aria-label="Eklenecek ürün türü" className={`${INPUT} sm:w-64`} value={add.subCategory} disabled={!add.category} onChange={(e) => setAdd({ ...add, subCategory: e.target.value })}>
            <option value="">Ürün türü seç</option>
            {subs.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className={GRADIENT_BTN} disabled={!add.keywords.trim()} onClick={() => void save()}>Sıraya ekle</button>
        </div>
        {msg && <p role="status" className="text-sm text-amber-300">{msg}</p>}
      </div>

      <div className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Kelime ara" className={`${INPUT} sm:w-64`} placeholder="Kelime ara" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value, page: 1 })} />
          <select aria-label="Kategori filtresi" className={`${INPUT} sm:w-48`} value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value, page: 1 })}>
            <option value="">Tüm kategoriler</option>
            {ETSY_CATALOG.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
          <label className="text-sm inline-flex items-center gap-1.5">
            <input type="checkbox" checked={filter.good} onChange={(e) => setFilter({ ...filter, good: e.target.checked, page: 1 })} /> Yalnız iyi
          </label>
          <span className="text-xs text-slate-400">{fmt(data?.total ?? null)} kelime</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-400">
              <tr><th className="py-1">Kelime</th><th>Kategori</th><th className="text-right">Arama</th><th className="text-right">Rekabet</th><th className="text-right">Zorluk</th><th className="text-right">İyi</th></tr>
            </thead>
            <tbody>
              {data?.items.map((k) => (
                <tr key={k.keyword} className="border-t border-slate-800">
                  <td className="py-1.5">{k.keyword}</td>
                  <td className="text-slate-400">{k.category ? `${k.category} · ${k.subCategory}` : "—"}</td>
                  <td className="text-right">{fmt(k.avgSearches)}</td>
                  <td className="text-right">{fmt(k.competition)}</td>
                  <td className="text-right">{fmt(k.difficulty)}</td>
                  <td className="text-right text-emerald-300">{k.good ? "✓" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <button className={GRADIENT_BTN} disabled={filter.page <= 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Önceki</button>
          <span className="text-slate-400">{filter.page} / {pages}</span>
          <button className={GRADIENT_BTN} disabled={filter.page >= pages} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Sonraki</button>
        </div>
      </div>
    </div>
  );
}
