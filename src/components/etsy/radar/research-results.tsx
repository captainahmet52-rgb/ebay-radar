"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_FILTERS, filterItems, usesReviews } from "@/lib/etsy/research-filter";
import type { ResearchDetail, ResearchSummary, ResearchSource } from "@/types/etsy-radar";
import { ResearchFilterBar } from "./research-filters";
import { ResearchGroup } from "./research-group";
import { ResearchHeader } from "./research-header";
import { ReviewButton } from "./research-reviews";
import { button, SendError, SendQueued, SendToolbar, useSendMatches } from "./match-send";

const POLL_MS = 10_000;
const LATE_MS = 30 * 60_000;
const LATE = {
  aliexpress: "Eklenti cevap vermedi. VDS'teki Chrome'da eklenti çalışıyor mu bak.",
  "1688": "1688 araması cevap vermedi. Biraz sonra tekrar bak.",
};
const DURATION: Record<ResearchSource, string> = { aliexpress: "Hepsi yaklaşık 10 dakika", "1688": "Genelde 1-2 dakika" };

export function ResearchResults({ id, onProgress }: { id: string; onProgress: (summary: ResearchSummary) => void }) {
  const [detail, setDetail] = useState<ResearchDetail | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  const [retriedAt, setRetriedAt] = useState(0);
  const lock = useRef(false);
  const sender = useSendMatches(`arastir-${id}`);
  const url = `/api/etsy/radar/research/${encodeURIComponent(id)}`;

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error();
        const { data } = await response.json() as { data: ResearchDetail };
        if (!alive) return;
        setDetail(data);
        setError(false);
        onProgress(data.research);
        const waiting = data.phrases.some((phrase) => phrase.status === "pending") || data.items.some((item) => item.review?.status === "pending");
        if (waiting) timer = window.setTimeout(load, POLL_MS);
      } catch {
        if (!alive) return;
        setError(true);
        timer = window.setTimeout(load, POLL_MS);
      }
    };
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [url, reloadKey, onProgress]);

  // phraseId yoksa açılmayan bütün ifadeler sıraya döner.
  const requeue = async (phraseId?: string) => {
    if (lock.current) return;
    lock.current = true;
    setRetrying(true);
    setRetryError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phraseId }) });
      const payload = await response.json().catch(() => ({})) as { data?: ResearchSummary; error?: string };
      if (response.ok && payload.data) {
        onProgress(payload.data);
        setRetriedAt(Date.now());
        setReloadKey((value) => value + 1);
      } else {
        setRetryError(payload.error || "Tekrar arama başlatılamadı.");
      }
    } catch {
      setRetryError("Tekrar arama başlatılamadı.");
    } finally {
      lock.current = false;
      setRetrying(false);
    }
  };

  const failure = error && (
    <div role="alert" className="space-y-2">
      <p className="text-sm text-red-200">Yüklenemedi, tekrar dene</p>
      <button type="button" onClick={() => setReloadKey((value) => value + 1)} className={button}>Tekrar dene</button>
    </div>
  );
  if (!detail) return <div>{failure || <p className="text-sm text-stone-400">Yükleniyor…</p>}</div>;

  const { research, phrases } = detail;
  const items = detail.items.map((item) => ({ ...item, sent: item.sent || sender.isSent(item.productId) }));
  const visible = filterItems(items, filters);
  const hidden = sender.selected.filter((productId) => !visible.some((item) => item.productId === productId)).length;
  const pending = phrases.some((phrase) => phrase.status === "pending");
  const aliexpress = research.source === "aliexpress";
  const unreviewed = items.filter((item) => item.review?.status !== "done").length;
  const reviewIds = items
    .filter((item) => sender.selected.includes(item.productId) && (!item.review || item.review.status === "failed"))
    .map((item) => item.productId);
  const late = Date.now() - Math.max(new Date(research.createdAt).getTime(), retriedAt) > LATE_MS;

  return (
    <div className="min-w-0 space-y-4">
      {failure}
      <ResearchHeader detail={detail} retrying={retrying} onRetryFailed={() => void requeue()} />
      {retryError && <p role="alert" className="text-sm text-red-200">{retryError}</p>}
      {pending && (
        <p aria-live="polite" className="text-sm text-stone-400">
          {late ? LATE[research.source] : `Aranıyor… ${DURATION[research.source]} sürer, ürünler geldikçe burada görünür.`}
        </p>
      )}
      {!phrases.some((phrase) => phrase.status !== "done") && !items.length && <p className="text-sm text-stone-400">Ürün bulunamadı. Başka bir kelime dene.</p>}
      <ResearchFilterBar filters={filters} reviews={aliexpress} onChange={setFilters} />
      {usesReviews(filters) && unreviewed > 0 && <p className="text-xs text-amber-200">Yorumu getirilmemiş {unreviewed} ürün gizli</p>}
      {items.length > 0 && (
        <div className="sticky top-2 z-10 space-y-2 rounded-2xl border border-white/10 bg-slate-950/95 p-3 text-sm text-stone-300">
          <SendToolbar items={items} sender={sender} selectAll={false} />
          {hidden > 0 && <p role="status" className="text-xs text-amber-200">{hidden} seçili ürün süzgeçte gizli</p>}
          {aliexpress && <ReviewButton url={url} ids={reviewIds} onQueued={() => setReloadKey((value) => value + 1)} />}
          <SendError sender={sender} />
          <SendQueued sender={sender} />
        </div>
      )}
      {phrases.map((phrase, index) => (
        <ResearchGroup
          key={phrase.id}
          phrase={phrase}
          items={visible.filter((item) => item.phraseId === phrase.id)}
          hasUnfiltered={items.some((item) => item.phraseId === phrase.id)}
          first={index === 0}
          lang={research.source === "1688" ? "zh" : undefined}
          sender={sender}
          retrying={retrying}
          onRetry={() => void requeue(phrase.id)}
        />
      ))}
    </div>
  );
}
