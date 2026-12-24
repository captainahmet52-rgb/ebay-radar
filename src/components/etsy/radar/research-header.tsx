"use client";

import { CircleCheck, Loader, TriangleAlert } from "lucide-react";
import type { ResearchDetail, ResearchPhrase } from "@/types/etsy-radar";
import { button } from "./match-send";

const STATUS = {
  done: { Icon: CircleCheck, className: "text-emerald-400", text: "tamamlandı" },
  failed: { Icon: TriangleAlert, className: "text-red-400", text: "açılmadı" },
  pending: { Icon: Loader, className: "animate-spin text-stone-400", text: "sırada" },
};

function PhraseChip({ phrase, lang }: { phrase: ResearchPhrase; lang?: string }) {
  const { Icon, className, text } = STATUS[phrase.status];
  return (
    <button type="button" onClick={() => document.getElementById(`phrase-${phrase.id}`)?.scrollIntoView({ behavior: "smooth" })} className={`${button} gap-1.5`}>
      <Icon aria-hidden className={`h-3.5 w-3.5 ${className}`} />
      <span className="sr-only">{text}:</span>
      <span lang={lang}>{phrase.query}</span>
      {phrase.label && <span className="text-stone-400">· {phrase.label}</span>}
      {phrase.status === "done" && <span className="text-stone-500">{phrase.count}</span>}
    </button>
  );
}

export function ResearchHeader({ detail, retrying, onRetryFailed }: { detail: ResearchDetail; retrying: boolean; onRetryFailed: () => void }) {
  const { research, phrases } = detail;
  const is1688 = research.source === "1688";
  const lang = is1688 ? "zh" : undefined;
  const first = phrases[0];
  const percent = research.total ? Math.round((research.done / research.total) * 100) : 0;
  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold text-white">{research.term}</h2>
          <p className="text-sm text-stone-400">
            {first && <>{is1688 ? "1688'de aranan" : "AliExpress'te aranan"}: <span lang={lang}>{first.query}</span>{first.label && ` (${first.label})`} · </>}
            {research.products} ürün · {research.done}/{research.total} ifade tamamlandı
          </p>
        </div>
        {phrases.some((phrase) => phrase.status === "failed") && (
          <button type="button" disabled={retrying} onClick={onRetryFailed} className={button}>Kalanları ara</button>
        )}
      </div>
      <div role="progressbar" aria-label="Arama ilerlemesi" aria-valuemin={0} aria-valuemax={research.total} aria-valuenow={research.done} className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full bg-orange-400" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex flex-wrap gap-2">
        {phrases.map((phrase) => <PhraseChip key={phrase.id} phrase={phrase} lang={lang} />)}
      </div>
    </header>
  );
}
