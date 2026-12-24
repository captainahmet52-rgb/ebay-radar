"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Package } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import type { RadarMatch } from "@/types/etsy-radar";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400";
const button = `inline-flex min-h-10 items-center justify-center rounded-xl border border-white/10 px-3 text-xs font-semibold text-stone-200 hover:border-orange-300/40 ${focus}`;

export function MatchPanel({ listingId, title, onClose }: { listingId: string; title: string; onClose: () => void }) {
  const [match, setMatch] = useState<RadarMatch | null>(null);
  const [error, setError] = useState(false);
  const [run, setRun] = useState<{ method: "GET" | "POST" }>({ method: "GET" });
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    body.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const step = async (method: "GET" | "POST"): Promise<void> => {
      try {
        const response = method === "GET"
          ? await fetch(`/api/etsy/radar/matches?listingId=${encodeURIComponent(listingId)}`)
          : await fetch("/api/etsy/radar/matches", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listingId }) });
        if (!response.ok) throw new Error("Benzer ürünler yüklenemedi");
        const { data } = await response.json() as { data: RadarMatch | null };
        if (!alive) return;
        if (!data) return step("POST");
        setMatch(data);
        if (data.status === "pending") timer = window.setTimeout(() => step("GET"), 5000);
      } catch { if (alive) setError(true); }
    };
    setError(false);
    setMatch(null);
    void step(run.method);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [listingId, run]);

  const again = <button type="button" onClick={() => setRun({ method: "POST" })} className={button}>Yeniden ara</button>;
  const late = match?.status === "pending" && Date.now() - new Date(match.requestedAt).getTime() > 600_000;

  return <Modal open onClose={onClose} title="AliExpress'te benzerleri" className="max-w-3xl">
    <div ref={body} tabIndex={-1} className="min-w-0 space-y-3 outline-none">
      <p className="break-words text-sm font-semibold text-stone-100">{title}</p>
      {match && <p className="break-words text-xs text-stone-500">Aranan: {match.query}</p>}
      <div aria-live="polite" className="text-sm text-stone-400">
        {error ? <div className="space-y-3"><p className="text-red-200">Yüklenemedi, tekrar dene</p><button type="button" onClick={() => setRun({ method: "GET" })} className={button}>Tekrar dene</button></div>
          : !match ? <p>Yükleniyor…</p>
          : match.status === "pending" ? <p>{late ? "Eklenti cevap vermedi. VDS'teki Chrome'da eklenti çalışıyor mu bak." : "Aranıyor… Genelde 1-2 dakika sürer."}</p>
          : match.status === "failed" ? <div className="space-y-3"><p>Benzer ürün bulunamadı.</p>{again}</div>
          : <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{match.items.map((item) => <article key={item.productId} className="min-w-0 overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-900">
              <div className="relative aspect-square bg-white/[0.04]">{item.imageUrl ? <Image src={item.imageUrl} alt={item.title} fill sizes="(max-width: 640px) 50vw, 240px" unoptimized className="object-cover" /> : <div className="flex h-full items-center justify-center"><Package className="h-9 w-9 text-stone-600" /></div>}</div>
              <div className="p-3">
                <h3 title={item.title} className="line-clamp-2 min-h-10 text-xs font-semibold leading-5 text-stone-100">{item.title}</h3>
                <p className="mt-2 text-sm font-bold text-orange-200">{item.price === null ? "—" : `${item.price.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${item.currency ?? ""}`}</p>
                <p className="mt-1 min-h-4 text-[10px] text-stone-400">{item.soldCount !== null && `${item.soldCount.toLocaleString("tr-TR")} satıldı`}</p>
                <a href={`https://www.aliexpress.com/item/${encodeURIComponent(item.productId)}.html`} target="_blank" rel="noopener noreferrer" className={`mt-2 block text-center text-[11px] font-semibold text-stone-300 hover:text-white ${focus}`}>AliExpress&apos;te aç</a>
              </div>
            </article>)}</div>
            {again}
          </div>}
      </div>
    </div>
  </Modal>;
}
