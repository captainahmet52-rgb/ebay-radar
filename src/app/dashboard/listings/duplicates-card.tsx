"use client";

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/fetcher";

const MAX_CLOSE = 5; // sunucu sınırı

interface Group {
  key: string;
  asin: string;
  store: string;
  keepId: string;
  listings: {
    id: string;
    title: string | null;
    ebayListingId: string;
    price: number | null;
    sales30d: number | null;
    watchCount: number | null;
    impressions30d: number | null;
    createdAt: string;
  }[];
}

export function DuplicatesCard({ onClosed }: { onClosed: () => void }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const { data, mutate } = useSWR<{ data: Group[]; meta: { total: number; totalPages: number } }>(
    `/api/listings/duplicates?page=${page}`,
    fetcher
  );
  const total = data?.meta?.total ?? 0;
  if (total === 0 && page === 1) return null;

  const refresh = () => {
    mutate();
    onClosed();
  };

  return (
    <div className="ln-cift bg-slate-900/50 border border-amber-500/30 rounded-2xl p-4 space-y-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full min-h-10 items-center justify-between gap-3 text-left"
      >
        <span className="text-sm font-medium text-amber-400">{total} üründe çift ilan var</span>
        <span className="text-xs text-slate-400">{open ? "Gizle" : "Göster"}</span>
      </button>
      {open && (
        <>
          {data?.data.map((group) => <GroupRow key={group.key} group={group} onDone={refresh} />)}
          {(data?.meta?.totalPages ?? 1) > 1 && (
            <div className="flex items-center justify-center gap-3">
              <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Önceki</Button>
              <span className="text-xs text-slate-400">{page} / {data?.meta.totalPages}</span>
              <Button size="sm" variant="ghost" disabled={page >= (data?.meta.totalPages ?? 1)} onClick={() => setPage(page + 1)}>Sonraki</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function GroupRow({ group, onDone }: { group: Group; onDone: () => void }) {
  const [picked, setPicked] = useState(group.keepId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keepId = group.listings.some((l) => l.id === picked) ? picked : group.keepId;
  const others = group.listings.filter((l) => l.id !== keepId).map((l) => l.id);

  async function close() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/listings/duplicates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepId, closeIds: others.slice(0, MAX_CLOSE) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(j.error ?? "Kapatılamadı.");
      else if (j.data.failed > 0) setError(`${j.data.failed} ilan kapatılamadı, hâlâ satışta. Tekrar dene, yine olmazsa eBay'den kapat.`);
      onDone();
    } catch {
      setError("Kapatılamadı.");
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <fieldset className="min-w-0 rounded-xl border border-slate-700/50 p-3 space-y-2">
      <legend className="px-1 text-xs text-slate-400 break-all">{group.asin} · {group.store}</legend>
      {group.listings.map((l) => (
        <label key={l.id} className="flex items-start gap-3 rounded-lg p-2 hover:bg-white/5">
          <input
            type="radio"
            name={group.key}
            checked={l.id === keepId}
            onChange={() => { setPicked(l.id); setConfirming(false); }}
            className="mt-1 h-4 w-4 flex-shrink-0 accent-violet-500"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-slate-300 line-clamp-2 break-words">{l.title}</span>
            <span className="block text-xs text-slate-400 break-words">
              No {l.ebayListingId} · Fiyat {l.price?.toFixed(2) ?? "—"} · 30g satış {l.sales30d ?? 0} · İzleyen {l.watchCount ?? 0} · Gösterim {l.impressions30d ?? 0} · {new Date(l.createdAt).toLocaleDateString("tr-TR")}
            </span>
          </span>
          {l.id === keepId && <span className="text-xs text-emerald-400">Kalsın</span>}
        </label>
      ))}
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-amber-400">{Math.min(others.length, MAX_CLOSE)} ilanın eBay adedi 0 olacak. Emin misin?</span>
          <Button size="sm" variant="danger" loading={busy} onClick={close}>Evet, yap</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Vazgeç</Button>
        </div>
      ) : (
        <Button size="sm" variant="secondary" className="w-full sm:w-auto min-h-10 sm:min-h-0" onClick={() => setConfirming(true)}>
          Ötekini stok dışı yap
        </Button>
      )}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </fieldset>
  );
}
