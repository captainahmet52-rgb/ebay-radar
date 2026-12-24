"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import type { RadarMatch } from "@/types/etsy-radar";
import { button, SendGrid, useSendMatches } from "./match-send";

export function MatchPanel({ listingId, title, onClose }: { listingId: string; title: string; onClose: () => void }) {
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    body.current?.focus();
    return () => opener?.focus();
  }, []);

  return <Modal open onClose={onClose} title="AliExpress'te benzerleri" className="max-w-4xl">
    <div ref={body} tabIndex={-1} className="min-w-0 space-y-3 outline-none">
      <p className="break-words text-sm font-semibold text-stone-100">{title}</p>
      <MatchResults listingId={listingId} />
    </div>
  </Modal>;
}

// key: a new listing starts with fresh selection and messages, and stops the old send loop.
export function MatchResults({ listingId }: { listingId: string }) {
  return <Results key={listingId} listingId={listingId} />;
}

function Results({ listingId }: { listingId: string }) {
  const [match, setMatch] = useState<RadarMatch | null>(null);
  const [error, setError] = useState(false);
  const [run, setRun] = useState<{ method: "GET" | "POST" }>({ method: "GET" });
  const sender = useSendMatches(listingId);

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

  const searchAgain = () => {
    sender.clearSelection();
    setRun({ method: "POST" });
  };
  const again = <button type="button" disabled={sender.sending} onClick={searchAgain} className={button}>Yeniden ara</button>;
  const late = match?.status === "pending" && Date.now() - new Date(match.requestedAt).getTime() > 600_000;

  return <div className="min-w-0 space-y-3">
    {match && <p className="break-words text-xs text-stone-500">Aranan: {match.query}</p>}
    <div aria-live="polite" className="text-sm text-stone-400">
      {error ? <div className="space-y-3"><p className="text-red-200">Yüklenemedi, tekrar dene</p><button type="button" onClick={() => setRun({ method: "GET" })} className={button}>Tekrar dene</button></div>
        : !match ? <p>Yükleniyor…</p>
        : match.status === "pending" ? <p>{late ? "Eklenti cevap vermedi. VDS'teki Chrome'da eklenti çalışıyor mu bak." : "Aranıyor… Genelde 1-2 dakika sürer."}</p>
        : match.status === "failed" ? <div className="space-y-3"><p>Benzer ürün bulunamadı.</p>{again}</div>
        : <div className="space-y-3"><SendGrid items={match.items} sender={sender} />{again}</div>}
    </div>
  </div>;
}
