"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ResearchList, ResearchSource, ResearchSummary } from "@/types/etsy-radar";
import { button } from "./match-send";
import { ResearchResults } from "./research-results";

const FAILED = "Araştırma başlatılamadı.";
const focusClass = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400";
const shortDate = (value: string) => new Date(value).toLocaleDateString("tr-TR", { day: "numeric", month: "short" });

const COPY = {
  aliexpress: {
    heading: "AliExpress'te ne arıyorsun?",
    text: "Bir kelime yaz (Türkçe ya da İngilizce). Yapay zekâ 10 farklı arama ifadesi daha üretir, hepsini AliExpress'te tarar ve ürünleri tek klasörde toplar.",
    placeholder: "ör. kostüm, mum, köpek tasması…",
  },
  "1688": {
    heading: "1688'de ne arıyorsun?",
    text: "Bir kelime yaz (Türkçe ya da İngilizce). Yapay zekâ kelimeni Çinceye çevirir, 10 farklı arama ifadesi daha üretir, hepsini 1688'de tarar ve ürünleri tek klasörde toplar.",
    placeholder: "ör. seramik kupa, rattan sepet, keçe oyuncak…",
  },
};

export function ResearchView({ source }: { source: ResearchSource }) {
  const [list, setList] = useState<ResearchList | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);
  const lock = useRef(false);
  const copy = COPY[source];

  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/etsy/radar/research?source=${source}`);
      if (!response.ok) throw new Error();
      const payload = await response.json() as { data: ResearchList };
      setList(payload.data);
    } catch {
      setError("Araştırmalar yüklenemedi.");
    }
  }, [source]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Açık araştırma ilerledikçe soldaki sayaç da güncellensin.
  const updateSummary = useCallback((summary: ResearchSummary) => {
    setList((old) => old && { ...old, items: old.items.map((item) => item.id === summary.id ? summary : item) });
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current || term.trim().length < 2) return;
    lock.current = true;
    setPosting(true);
    setError("");
    try {
      const response = await fetch("/api/etsy/radar/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, term: term.trim() }),
      });
      const payload = await response.json().catch(() => ({})) as { data?: ResearchSummary; error?: string };
      if (response.ok && payload.data) {
        setTerm("");
        setOpen(payload.data.id);
        await reload();
      } else {
        setError(payload.error || FAILED);
      }
    } catch {
      setError(FAILED);
    } finally {
      lock.current = false;
      setPosting(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-white/[0.08] bg-slate-900 p-4">
        <h2 className="text-lg font-semibold text-white">{copy.heading}</h2>
        <p className="text-sm leading-6 text-stone-400">{copy.text}</p>
        <label htmlFor="research-term" className="sr-only">Aranacak kelime</label>
        <input
          id="research-term"
          maxLength={60}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={copy.placeholder}
          className={`min-h-11 w-full rounded-xl border border-white/10 bg-slate-950 px-3 text-sm text-white ${focusClass}`}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={term.trim().length < 2 || posting || list?.remaining === 0} className={`${button} bg-orange-400/15 text-orange-100`}>
            {posting ? "Hazırlanıyor…" : "Araştır"}
          </button>
          {list && <span className="text-xs text-stone-400">Bugün kalan: {list.remaining}/{list.limit}</span>}
        </div>
        {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
      </form>
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <section className="space-y-2">
          <h3 className="font-semibold text-stone-200">Araştırmalarım</h3>
          {list?.items.length ? list.items.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={open === item.id}
              onClick={() => setOpen(item.id)}
              className={`block w-full rounded-xl border p-3 text-left text-sm ${focusClass} ${open === item.id ? "border-orange-400/50 bg-orange-400/10 text-orange-200" : "border-white/10 bg-white/[0.025] text-stone-300"}`}
            >
              <span className="block truncate font-semibold">{item.term}</span>
              <span className="block text-xs text-stone-500">{item.products} ürün · {shortDate(item.createdAt)}</span>
              {item.done < item.total && <span className="text-xs text-stone-500">{item.done}/{item.total}</span>}
            </button>
          )) : <p className="text-sm text-stone-500">Henüz araştırma yok. Yukarıya bir kelime yaz.</p>}
        </section>
        {open
          ? <ResearchResults key={open} id={open} onProgress={updateSummary} />
          : <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-stone-500">Bir araştırma başlat ya da soldan bir klasör aç.</div>}
      </div>
    </div>
  );
}
